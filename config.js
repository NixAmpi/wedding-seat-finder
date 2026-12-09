/*
 * ============================================================
 *  EVENT SETTINGS: everything you need to edit is here.
 *  The guest list lives in guests.json.
 * ============================================================
 */
window.SEAT_CONFIG = {
  // ---- The couple & the event ----
  // Easiest to edit in /admin.html, "Event Details" tab. Used everywhere: header, browser tab,
  // favicon, link preview, QR card. Leave any optional field "" to hide it.
  event: {
    partner1: "Marnix",
    partner2: "Rebekah",
    separator: "&",                // "&", "and" or "+"
    initials: "",                  // monogram; "" = automatic from the names (e.g. "J & S")
    date: "2026-12-20",            // YYYY-MM-DD
    dateFormat: "long",            // "long" = December 20, 2026 · "numeric" = 20.12.2026 · "filipino" = Linggo, Disyembre 20, 2026
    time: "",                      // ceremony time, 24h "15:30" (optional)
    venue: "",                     // venue name (optional)
    location: "Tagaytay",          // city / location, shown after the date
    hashtag: "#MarnixAndRebekahForever",                   // e.g. "#JuanAndSofiaForever" (optional)
    welcome: ""                    // short welcome message under the header (optional)
  },

  // Where the site is deployed. Used by qr.html for the QR code.
  // Leave "" to use the address qr.html is opened from.
  siteUrl: "https://findmyseat.pages.dev/",

  // ---- Live editing (Supabase) ----
  // With these set, the guest list, seat plan, event details and theme come from the database,
  // and "Publish" in /admin.html updates the site straight away (no redeploy).
  // The key is the publishable key: it is meant to be public. Set url to "" to go back to the JSON files.
  supabase: {
    url: "https://scbmjqypjaibcgugkmhh.supabase.co",
    key: "sb_publishable_VilvlWzK1fNKHGk76ktEkg_dxo5dIH6"
  },

  // ---- Seat plan & editor ----
  // The venue map comes from layout.json. Edit it visually at /admin.html.
  // The PIN below only keeps casual visitors out of the editor. It is NOT real security
  // (anyone can read this file). Set "" to turn the PIN screen off.
  adminPin: "2026",

  // ---- Theme ----
  // Colours, fonts, decorations and celebration effect all come from one theme in themes.json.
  // Presets: sage-garden, dusty-blue, navy-gold, blush-rose, terracotta-boho, emerald-luxe,
  //          lavender-dream, burgundy-wine, classic-bw, champagne-neutral (or your own, made at /admin.html).
  // Try any theme without changing this line by adding ?theme=<id> to the address, e.g. /?theme=dusty-blue
  theme: "burgundy-wine",

  // ---- Toggles ----
  darkMode: true,   // true = follow the phone's light/dark setting, false = always light
  confetti: true,   // celebration effect when a guest finds their table (style is set by the theme)
  haptics: true,    // tiny vibration on success (Android phones)

  // ---- "Want One?" card ----
  contact: {
    headline: "Want a seat finder for your event?",
    message: "Elegant, QR-ready seat finders for weddings, debuts and corporate events.",
    messengerUrl: "https://m.me/ma.ampeloquio14",   // set "" to hide the Messenger button
    email: ""                                       // set "" to hide the email button
  }
};
