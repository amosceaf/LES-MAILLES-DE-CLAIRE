import { createClient } from "https://esm.sh/@neon/neon-js@0.10.2/supabase";

const AUTH_URL = "https://ep-mute-rain-bgey2qw6.neonauth.c-9.eu-central-1.aws.neon.tech/lmc/auth";
const DATA_API_URL = "https://ep-mute-rain-bgey2qw6.apirest.c-9.eu-central-1.aws.neon.tech/lmc/rest/v1";
const db = createClient({
  auth: { url: AUTH_URL, allowAnonymous: true },
  dataApi: { url: DATA_API_URL, options: { db: { schema: "public" } } }
});

async function applyStoreSettings() {
  try {
    const { data, error } = await db.from("lmc_public_store_settings")
      .select("store_name,slogan,contact_email,whatsapp,address,delivery_info")
      .eq("id", 1).maybeSingle();
    if (error || !data) return;

    const email = String(data.contact_email || "").trim();
    if (email) {
      document.querySelectorAll('a[href^="mailto:"]').forEach(a => {
        a.href = "mailto:" + email;
        if (a.dataset.storeEmailLabel === "true") a.textContent = email;
      });
    }

    const digits = String(data.whatsapp || "").replace(/\D/g, "");
    const international = digits ? (digits.startsWith("225") ? digits : "225" + digits) : "";
    if (international) {
      document.querySelectorAll('a[href*="wa.me"]').forEach(a => {
        const u = new URL(a.href);
        u.pathname = "/" + international;
        a.href = u.toString();
      });
      document.querySelectorAll('a[href^="tel:"]').forEach(a => {
        a.href = "tel:+" + international;
        if (a.dataset.storePhoneLabel === "true") a.textContent = "+" + international;
      });
    }

    document.querySelectorAll("[data-lmc-store-name]").forEach(el => el.textContent = data.store_name || "Les Mailles de Claire");
    document.querySelectorAll("[data-lmc-slogan]").forEach(el => el.textContent = data.slogan || "");
    document.querySelectorAll("[data-lmc-delivery]").forEach(el => el.textContent = data.delivery_info || "");
    document.querySelectorAll("[data-lmc-address]").forEach(el => el.textContent = data.address || "");
  } catch (error) {
    console.warn("LMC store settings unavailable", error);
  }
}

applyStoreSettings();
