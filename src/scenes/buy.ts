import { Scenes, Markup } from "telegraf";
import { PrismaClient } from "@prisma/client";
import { messages } from "../locales";
import { getAdminAddress } from "../blockchain/tonClient";

const prisma = new PrismaClient();

export const buyScene = new Scenes.WizardScene(
  "buy_scene",
  async (ctx: any) => {
    const lang = ctx.session.lang || "en";
    await ctx.reply(messages[lang].buy_item_prompt);
    return ctx.wizard.next();
  },
  async (ctx: any) => {
    const text = ctx.message.text;
    const lang = ctx.session.lang || "en";
    if (!text || text.length < 5) {
      await ctx.reply(messages[lang].invalid_nft);
      return;
    }
    ctx.wizard.state.itemInfo = text;
    await ctx.reply(messages[lang].buy_seller_prompt);
    return ctx.wizard.next();
  },
  async (ctx: any) => {
    const text = ctx.message.text;
    const lang = ctx.session.lang || "en";
    if (!text || (!text.startsWith("@") && isNaN(parseInt(text)))) {
      await ctx.reply(messages[lang].invalid_user);
      return;
    }
    ctx.wizard.state.sellerId = text;
    await ctx.reply(messages[lang].select_type === "Select deal type:" ? "How much are you paying in TON?" : "Qancha TON to'lamoqchisiz?");
    return ctx.wizard.next();
  },
  async (ctx: any) => {
    let text = ctx.message.text.toLowerCase().replace("ton", "").trim();
    const amount = parseFloat(text);
    if (isNaN(amount)) {
      const lang = ctx.session.lang || "en";
      await ctx.reply("❌ Please enter a valid number (e.g., 7 or 7.5 TON)");
      return;
    }
    ctx.wizard.state.amount = amount;
    const lang = ctx.session.lang || "en";
    
    try {
      const deal = await prisma.deal.create({
        data: {
          type: "buying",
          itemInfo: ctx.wizard.state.itemInfo,
          buyerTgId: BigInt(ctx.from.id),
          amount: amount,
          status: "PENDING",
          sellerTgId: 0n,
        },
      });

      const botUsername = ctx.botInfo.username;
      const dealLink = `https://t.me/${botUsername}?start=deal_${deal.id}`;
      
      const lang = ctx.session.lang || "en";
      await ctx.reply(messages[lang].deal_created.replace("{id}", deal.id));

      await ctx.replyWithMarkdown(
        `${messages[lang].deal_title}\n\n` +
        `${messages[lang].item_label} ${deal.itemInfo}\n` +
        `${messages[lang].price_label} ${deal.amount} TON\n\n` +
        messages[lang].share_msg,
        Markup.inlineKeyboard([
          [Markup.button.url(messages[lang].share_button, `https://t.me/share/url?url=${encodeURIComponent(dealLink)}&text=${encodeURIComponent(messages[lang].deal_title)}`)]
        ])
      );
    } catch (err) {
      console.error("Deal creation error:", err);
      await ctx.reply("❌ Bitim yaratishda xatolik yuz berdi. Iltimos, qaytadan urinib ko'ring.");
    }

    return ctx.scene.leave();
  }
);
