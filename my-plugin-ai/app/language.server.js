// Admin UI language of a shop: the merchant's choice (ShopSettings.language), English by
// default. The Shopify Admin locale (?locale=vi) is still saved as adminLocale for reference.

import prisma from "./db.server";
import { resolveLanguage } from "./i18n";

export async function getShopLanguage(shop, localeParam = null) {
  const settings = await prisma.shopSettings.findUnique({
    where: { shop },
    select: { language: true, adminLocale: true },
  });
  let adminLocale = settings?.adminLocale ?? null;
  if (localeParam && localeParam !== adminLocale) {
    adminLocale = localeParam;
    await prisma.shopSettings.upsert({
      where: { shop },
      update: { adminLocale },
      create: { shop, adminLocale },
    });
  }
  const lang = resolveLanguage(settings?.language);
  return { setting: lang, lang };
}

export async function setShopLanguage(shop, language) {
  const value = language === "vi" ? "vi" : "en";
  await prisma.shopSettings.upsert({
    where: { shop },
    update: { language: value },
    create: { shop, language: value },
  });
  return value;
}
