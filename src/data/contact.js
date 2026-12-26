/* WAF — Contact links, all from site.json → contact (single source).
   customerService: header, footer, service pages, About, privacy, bot.
   roadside (the mobile service bus): every roadside call button (hero mobile-service slide, home roadside section, roadside-assistance page) and the bot.
   floatingWhatsapp: the floating WhatsApp button on every page only. */
import site from "./site.json";

const { contact } = site;
const LINES = ["customerService", "roadside", "floatingWhatsapp"];

/* Build-time check: each number written three ways must agree, and the old
   temporary number may never come back. */
for (const key of LINES) {
  const line = contact?.[key];
  if (!line) throw new Error(`site.json: contact.${key} is missing`);
  if (!/^05\d{8}$/.test(line.display)) throw new Error(`site.json: contact.${key}.display must look like 05XXXXXXXX`);
  if (line.intl !== `+966${line.display.slice(1)}`) throw new Error(`site.json: contact.${key}.intl does not match its display number`);
  if (line.whatsapp !== line.intl.slice(1)) throw new Error(`site.json: contact.${key}.whatsapp does not match its intl number`);
}
if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(contact.email ?? "")) throw new Error("site.json: contact.email is missing or invalid");
if (JSON.stringify(site).includes("556240110")) throw new Error("site.json: the old temporary number 0556240110 is still present");

export const phoneOf = (line = "customerService") => contact[line].display;
export const telHref = (line = "customerService") => `tel:${contact[line].intl}`;
export const whatsappHref = (line = "customerService") => `https://wa.me/${contact[line].whatsapp}`;
export const email = contact.email;
export const mailHref = `mailto:${contact.email}`;
