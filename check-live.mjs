import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE_PATH = path.join(__dirname, "state.json");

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

const WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL?.trim();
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

async function sendDiscordWebhook({ platform, color, title, url, image, startedAt, isTest = false }) {
  if (!WEBHOOK_URL) {
    throw new Error("DISCORD_WEBHOOK_URL is not set.");
  }

  const content = isTest
    ? `@everyone ✅ **TEST NOTIF ERINE JKT48 BERHASIL!**\nBot pemantau **IDN Live & SHOWROOM** Erine JKT48 sudah terhubung ke channel ini!`
    : `@everyone 🚨 **WAKEUP!! ERINE JKT48 LAGI LIVE DI ${platform}!!** 🚨\nLangsung tonton sekarang: ${url}`;

  const payload = {
    username: "Erine JKT48 Live Notif",
    avatar_url: CONFIG.fallbackAvatar,
    content,
    embeds: [
      {
        title: isTest ? "Notifikasi Erine JKT48 Aktif (IDN Live + SHOWROOM)" : title,
        url,
        description: isTest
          ? `Kalau pesan ini bunyi di HP kamu, artinya notif sudah siap 100%!\n\n• **SHOWROOM:** [JKT48_Erine](${CONFIG.showroomProfileUrl})\n• **IDN Live:** [jkt48_erine](${CONFIG.idnProfileUrl})`
          : `**${CONFIG.memberName}** baru saja mulai live di **${platform}**!\nKlik judul di atas atau link berikut untuk langsung nonton:\n👉 ${url}`,
        color,
        image: image ? { url: image } : undefined,
        footer: {
          text: isTest
            ? "Erine Live Notifier • Test Mode"
            : `Erine Live Notifier • ${platform}`,
        },
        timestamp: startedAt || new Date().toISOString(),
      },
    ],
    allowed_mentions: { parse: ["everyone"] },
  };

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

async function main() {
  if (IS_TEST) {
    await sendDiscordWebhook({
      platform: "IDN Live & SHOWROOM",
      color: 0xff5c8a,
      title: "Test Notifikasi Erine JKT48",
      url: CONFIG.showroomProfileUrl,
      image: CONFIG.fallbackAvatar,
      isTest: true,
    });
    console.log("Test Discord notification sent successfully!");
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
    await sendDiscordWebhook({
      platform: "SHOWROOM",
      color: 0xff2d55,
      title: `🔴 [SHOWROOM] ${showroom.title}`,
      url: showroom.url,
      image: showroom.image,
      startedAt: showroom.startedAt,
    });
    state.lastShowroomLiveId = showroom.id;
    stateChanged = true;
    console.log("Sent SHOWROOM live notification!");
  }

  if (idn.isLive && idn.id !== state.lastIdnSlug) {
    await sendDiscordWebhook({
      platform: "IDN LIVE",
      color: 0xe60012,
      title: `🔴 [IDN Live] ${idn.title}`,
      url: idn.url,
      image: idn.image,
      startedAt: idn.startedAt,
    });
    state.lastIdnSlug = idn.id;
    stateChanged = true;
    console.log("Sent IDN Live notification!");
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
