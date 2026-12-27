import fs from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import nodemailer from "nodemailer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE_PATH = path.join(__dirname, "state.json");

// Load local .env if present (gitignored; never overrides GitHub Actions Secrets)
const LOCAL_ENV_PATH = path.join(__dirname, ".env");
if (existsSync(LOCAL_ENV_PATH)) {
  for (const rawLine of readFileSync(LOCAL_ENV_PATH, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && !process.env[key]) {
      process.env[key] = val;
    }
  }
}

const CONFIG = {
  memberName: "Erine JKT48",
  showroomUrlKey: "JKT48_Erine",
  showroomRoomId: 510000,
  showroomProfileUrl: "https://www.showroom-live.com/r/JKT48_Erine",
  idnUsername: "jkt48_erine",
  idnProfileUrl: "https://www.idn.app/jkt48_erine",
  fallbackAvatar:
    "https://static.showroom-live.com/image/room/cover/1dcb1281d3280600c17e1881a5a97e17051f795b65b26b0ae42841acc779facd_s.jpeg",
};

const WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL?.trim() || "";
const DISCORD_PING_COUNT = Math.max(1, Math.min(10, Number(process.env.DISCORD_PING_COUNT) || 5));
const GMAIL_USER = process.env.GMAIL_USER?.trim() || "";
const GMAIL_APP_PASSWORD = (process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "");
const GMAIL_TO = process.env.GMAIL_TO?.trim() || GMAIL_USER;
const IS_TEST = process.argv.includes("--test") || process.env.SEND_TEST === "true";

async function fetchJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(12000),
    headers: {
      "User-Agent": "ErineLiveNotifier/1.0",
      ...options.headers,
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return res.json();
}

async function readState() {
  try {
    const raw = await fs.readFile(STATE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return {
      lastShowroomLiveId: parsed.lastShowroomLiveId ?? null,
      lastIdnSlug: parsed.lastIdnSlug ?? null,
    };
  } catch {
    return { lastShowroomLiveId: null, lastIdnSlug: null };
  }
}

async function writeState(state) {
  await fs.writeFile(STATE_PATH, JSON.stringify(state, null, 2) + "\n", "utf8");
}

async function fetchCrstlnzFallback() {
  try {
    const data = await fetchJson("https://api.crstlnz.my.id/api/now_live?group=jkt48");
    return Array.isArray(data) ? data : [];
  } catch (err) {
    console.warn("Fallback crstlnz failed:", err.message);
    return [];
  }
}

async function checkShowroom(fallbackList) {
  try {
    const data = await fetchJson(
      `https://www.showroom-live.com/api/room/status?room_url_key=${CONFIG.showroomUrlKey}`
    );
    if (data?.is_live) {
      const liveId = String(data.live_id || data.started_at || Date.now());
      return {
        isLive: true,
        id: liveId,
        title: data.room_name || `${CONFIG.memberName} SHOWROOM`,
        url: CONFIG.showroomProfileUrl,
        image: data.image_s || CONFIG.fallbackAvatar,
        startedAt: data.started_at ? new Date(data.started_at * 1000).toISOString() : new Date().toISOString(),
        source: "showroom-official",
      };
    }
    return { isLive: false, source: "showroom-official" };
  } catch (err) {
    console.warn("Official Showroom check failed, trying fallback:", err.message);
  }

  const sr = fallbackList.find(
    (item) =>
      item?.type === "showroom" &&
      (item.room_id === CONFIG.showroomRoomId ||
        String(item.url_key || "").toLowerCase() === CONFIG.showroomUrlKey.toLowerCase())
  );

  if (sr) {
    return {
      isLive: true,
      id: String(sr.live_id || sr.started_at || sr.room_id),
      title: sr.name || `${CONFIG.memberName} SHOWROOM`,
      url: CONFIG.showroomProfileUrl,
      image: sr.img || sr.img_alt || CONFIG.fallbackAvatar,
      startedAt: sr.started_at || new Date().toISOString(),
      source: "crstlnz-fallback",
    };
  }

  return { isLive: false, source: "crstlnz-fallback" };
}

async function checkIdnLive(fallbackList) {
  try {
    const query = `
      query GetLivestreams($page: Int!) {
        getLivestreams(category: "all", page: $page) {
          slug
          title
          image_url
          creator {
            name
            username
          }
        }
      }
    `;

    for (let page = 1; page <= 5; page++) {
      const res = await fetchJson("https://api.idn.app/graphql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, variables: { page } }),
      });

      const streams = res?.data?.getLivestreams || [];
      const found = streams.find(
        (s) => String(s?.creator?.username || "").toLowerCase() === CONFIG.idnUsername
      );

      if (found) {
        return {
          isLive: true,
          id: String(found.slug),
          title: found.title || `${CONFIG.memberName} IDN Live`,
          url: `https://www.idn.app/${CONFIG.idnUsername}/live/${found.slug}`,
          image: found.image_url || CONFIG.fallbackAvatar,
          startedAt: new Date().toISOString(),
          source: "idn-graphql",
        };
      }

      if (streams.length < 12) break;
    }

    return { isLive: false, source: "idn-graphql" };
  } catch (err) {
    console.warn("Official IDN GraphQL check failed, trying fallback:", err.message);
  }

  const idn = fallbackList.find(
    (item) =>
      item?.type === "idn" &&
      String(item.url_key || "").toLowerCase() === CONFIG.idnUsername
  );

  if (idn) {
    const slug = String(idn.slug || idn.started_at || "live");
    return {
      isLive: true,
      id: slug,
      title: idn.slug ? idn.slug.replace(/-\d+$/, "").replace(/-/g, " ") : `${CONFIG.memberName} IDN Live`,
      url: idn.slug ? `https://www.idn.app/${CONFIG.idnUsername}/live/${idn.slug}` : CONFIG.idnProfileUrl,
      image: idn.img || idn.img_alt || CONFIG.fallbackAvatar,
      startedAt: idn.started_at || new Date().toISOString(),
      source: "crstlnz-fallback",
    };
  }

  return { isLive: false, source: "crstlnz-fallback" };
}

async function postWebhook(payload) {
  const res = await fetch(WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Discord Webhook error ${res.status}: ${errText}`);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function sendDiscordWebhook({ platform, color, title, url, image, startedAt, isTest = false }) {
  if (!WEBHOOK_URL) return false;

  const content = isTest
    ? `@everyone 🚨 **TEST ALARM ERINE JKT48 (1/${DISCORD_PING_COUNT})!!** 🚨\nBot pemantau **IDN Live & SHOWROOM** Erine JKT48 sudah terhubung!`
    : `@everyone 🚨 **WAKEUP!! ERINE JKT48 LAGI LIVE DI ${platform}!! (1/${DISCORD_PING_COUNT})** 🚨\nLangsung tonton sekarang: ${url}`;

  const firstPayload = {
    username: "Erine JKT48 Live Notif",
    avatar_url: CONFIG.fallbackAvatar,
    content,
    embeds: [
      {
        title: isTest ? "Notifikasi Erine JKT48 Aktif (IDN Live + SHOWROOM)" : title,
        url,
        description: isTest
          ? `Bot siap memantau 24 jam & ping ${DISCORD_PING_COUNT}x biar nggak kelewat!\n\n• **SHOWROOM:** [JKT48_Erine](${CONFIG.showroomProfileUrl})\n• **IDN Live:** [jkt48_erine](${CONFIG.idnProfileUrl})`
          : `**${CONFIG.memberName}** baru saja mulai live di **${platform}**!\nKlik link berikut untuk langsung nonton:\n👉 ${url}`,
        color,
        image: image ? { url: image } : undefined,
        footer: {
          text: isTest ? "Erine Live Notifier • Test Mode" : `Erine Live Notifier • ${platform}`,
        },
        timestamp: startedAt || new Date().toISOString(),
      },
    ],
    allowed_mentions: { parse: ["everyone"] },
  };

  await postWebhook(firstPayload);

  // Kirim ping lanjutan jeda 1.2 detik biar HP getar/bunyi berkali-kali kayak alarm (aman dari rate-limit)
  for (let i = 2; i <= DISCORD_PING_COUNT; i++) {
    await sleep(1200);
    const followUpContent = isTest
      ? `@everyone 🚨 **WAKEUP!! TEST NOTIF ERINE JKT48 (${i}/${DISCORD_PING_COUNT})!!** 🚨`
      : `@everyone 🚨 **WAKEUP!! ERINE JKT48 LIVE DI ${platform}!! (${i}/${DISCORD_PING_COUNT})** 🚨\nSikat nonton sekarang: ${url}`;

    await postWebhook({
      username: "Erine JKT48 Live Notif",
      avatar_url: CONFIG.fallbackAvatar,
      content: followUpContent,
      allowed_mentions: { parse: ["everyone"] },
    });
  }

  return true;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendGmail({ platform, title, url, image, isTest = false }) {
  if (!GMAIL_USER || !GMAIL_APP_PASSWORD) return false;

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: GMAIL_USER,
      pass: GMAIL_APP_PASSWORD,
    },
  });

  const subject = isTest
    ? "✅ TEST NOTIF ERINE JKT48 BERHASIL!"
    : `🔴 WAKEUP!! ERINE JKT48 LIVE DI ${platform}!!`;

  const text = isTest
    ? `Test notifikasi Erine JKT48 (IDN Live & SHOWROOM) berhasil masuk ke Gmail kamu!\n\nSHOWROOM: ${CONFIG.showroomProfileUrl}\nIDN Live: ${CONFIG.idnProfileUrl}`
    : `ERINE JKT48 LAGI LIVE DI ${platform}!\n\nJudul: ${title}\nLangsung tonton sekarang: ${url}`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; background: #fff5f8; border: 1px solid #ffd1df; border-radius: 16px; overflow: hidden;">
      <div style="background: #ff2d55; color: #ffffff; padding: 18px 20px; text-align: center;">
        <div style="font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.9;">
          ${isTest ? "TEST NOTIFIKASI" : `LIVE SEKARANG • ${escapeHtml(platform)}`}
        </div>
        <h2 style="margin: 6px 0 0; font-size: 20px;">
          ${isTest ? "✅ Notif Erine JKT48 Sudah Aktif!" : "🚨 ERINE JKT48 LAGI LIVE!!"}
        </h2>
      </div>
      <div style="padding: 20px; text-align: center; color: #222222;">
        ${
          image
            ? `<img src="${escapeHtml(image)}" alt="Erine JKT48" style="width: 100%; max-width: 340px; border-radius: 12px; margin-bottom: 14px;" />`
            : ""
        }
        <p style="font-size: 16px; font-weight: 600; margin: 0 0 10px;">
          ${escapeHtml(isTest ? "Pemantau IDN Live & SHOWROOM 24 Jam" : title)}
        </p>
        ${
          isTest
            ? `<p style="font-size: 14px; color: #555; margin: 0 0 18px;">Kalau email ini bunyi di HP kamu, artinya notif Gmail sudah siap 100%! Begitu Erine mulai live di IDN Live atau SHOWROOM, email seperti ini akan langsung masuk otomatis.</p>`
            : `<p style="font-size: 14px; color: #555; margin: 0 0 18px;">Erine baru saja mulai siaran langsung di <strong>${escapeHtml(platform)}</strong>. Langsung klik tombol di bawah buat nonton!</p>`
        }
        <a href="${escapeHtml(url)}" style="display: inline-block; background: #ff2d55; color: #ffffff; text-decoration: none; font-weight: 700; padding: 12px 24px; border-radius: 999px; font-size: 15px;">
          ${isTest ? "Buka SHOWROOM Erine" : `Tonton di ${escapeHtml(platform)} →`}
        </a>
        ${
          isTest
            ? `<div style="margin-top: 12px;"><a href="${CONFIG.idnProfileUrl}" style="color: #ff2d55; font-size: 14px; text-decoration: none;">Atau buka IDN Live Erine →</a></div>`
            : ""
        }
      </div>
    </div>
  `;

  await transporter.sendMail({
    from: `"Erine JKT48 Live Notif" <${GMAIL_USER}>`,
    to: GMAIL_TO,
    subject,
    text,
    html,
  });

  return true;
}

async function notifyAll(payload) {
  const results = await Promise.allSettled([
    sendGmail(payload),
    sendDiscordWebhook(payload),
  ]);

  let sentCount = 0;
  const errors = [];

  for (const [idx, r] of results.entries()) {
    const channel = idx === 0 ? "Gmail" : "Discord";
    if (r.status === "fulfilled" && r.value) {
      console.log(`Notification sent via ${channel}!`);
      sentCount++;
    } else if (r.status === "rejected") {
      console.error(`${channel} notification failed:`, r.reason?.message || r.reason);
      errors.push(`${channel}: ${r.reason?.message || r.reason}`);
    }
  }

  if (sentCount === 0) {
    if (errors.length > 0) {
      throw new Error(`All notification channels failed: ${errors.join("; ")}`);
    }
    throw new Error(
      "No notification channel configured! Set GMAIL_USER + GMAIL_APP_PASSWORD and/or DISCORD_WEBHOOK_URL."
    );
  }
}

async function main() {
  if (IS_TEST) {
    await notifyAll({
      platform: "IDN Live & SHOWROOM",
      color: 0xff5c8a,
      title: "Test Notifikasi Erine JKT48",
      url: CONFIG.showroomProfileUrl,
      image: CONFIG.fallbackAvatar,
      isTest: true,
    });
    return;
  }

  const state = await readState();
  const fallbackList = await fetchCrstlnzFallback();

  const [showroom, idn] = await Promise.all([
    checkShowroom(fallbackList),
    checkIdnLive(fallbackList),
  ]);

  console.log("Check result:", {
    showroom: showroom.isLive ? `LIVE (${showroom.id})` : "offline",
    idn: idn.isLive ? `LIVE (${idn.id})` : "offline",
  });

  let stateChanged = false;

  if (showroom.isLive && showroom.id !== state.lastShowroomLiveId) {
    await notifyAll({
      platform: "SHOWROOM",
      color: 0xff2d55,
      title: `🔴 [SHOWROOM] ${showroom.title}`,
      url: showroom.url,
      image: showroom.image,
      startedAt: showroom.startedAt,
    });
    state.lastShowroomLiveId = showroom.id;
    stateChanged = true;
  }

  if (idn.isLive && idn.id !== state.lastIdnSlug) {
    await notifyAll({
      platform: "IDN LIVE",
      color: 0xe60012,
      title: `🔴 [IDN Live] ${idn.title}`,
      url: idn.url,
      image: idn.image,
      startedAt: idn.startedAt,
    });
    state.lastIdnSlug = idn.id;
    stateChanged = true;
  }

  if (stateChanged) {
    await writeState(state);
    console.log("Updated state.json:", state);
  } else {
    console.log("No new live started. State unchanged.");
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
