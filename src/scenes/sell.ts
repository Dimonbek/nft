import { Scenes, Composer, Markup } from "telegraf";
import { PrismaClient } from "@prisma/client";
import { messages } from "../locales";
import { getAdminAddress } from "../blockchain/tonClient";

const prisma = new PrismaClient();

export const sellScene = new Scenes.WizardScene(
  "sell_scene",
  async (ctx: any) => {
    const lang = ctx.session.lang || "en";
    await ctx.reply(messages[lang].sell_item_prompt);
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
    await ctx.reply(messages[lang].sell_buyer_prompt);
    return ctx.wizard.next();
  },
  async (ctx: any) => {
    const text = ctx.message.text;
    const lang = ctx.session.lang || "en";
    if (!text || (!text.startsWith("@") && isNaN(parseInt(text)))) {
      await ctx.reply(messages[lang].invalid_user);
      return;
    }
    ctx.wizard.state.buyerId = text;
    await ctx.reply(messages[lang].sell_wallet_prompt);
    return ctx.wizard.next();
  },
  async (ctx: any) => {
    const wallet = ctx.message.text;
    const lang = ctx.session.lang || "en";
    // Simple TON wallet address validation (starts with E or U, 48 chars)
    if (!wallet || wallet.length < 40) {
      await ctx.reply(messages[lang].invalid_wallet);
      return;
    }
    ctx.wizard.state.sellerWallet = wallet;
    
    // Create deal in DB
    const deal = await prisma.deal.create({
      data: {
        type: "selling",
        itemInfo: ctx.wizard.state.itemInfo,
        buyerId: ctx.wizard.state.buyerId,
        sellerTgId: ctx.from.id,
        sellerWallet: ctx.wizard.state.sellerWallet,
        status: "PENDING",
      },
    });

    const adminWallet = await getAdminAddress();
    const botUsername = ctx.botInfo.username;
    const dealLink = `https://t.me/${botUsername}?start=deal_${deal.id}`;
    
    await ctx.reply(
      messages[lang].deal_created.replace("{id}", deal.id)
    );
    
    await ctx.replyWithMarkdown(
      messages[lang].escrow_warning.replace("{wallet}", adminWallet),
      { 
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [Markup.button.url(messages[lang].share_button, `https://t.me/share/url?url=${encodeURIComponent(dealLink)}&text=${encodeURIComponent(messages[lang].deal_title)}`)]
        ])
      }
    );

    return ctx.scene.leave();
  }
);
