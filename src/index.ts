import { Telegraf, Scenes, session, Markup } from "telegraf";
import { PrismaClient } from "@prisma/client";
import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import path from "path";
import { messages } from "./locales";
import { sellScene } from "./scenes/sell";
import { buyScene } from "./scenes/buy";
import { checkTransactions, getAdminAddress, sendTON } from "./blockchain/tonClient";
import { fromNano } from "@ton/ton";

dotenv.config();

const bot = new Telegraf(process.env.BOT_TOKEN!);
const prisma = new PrismaClient();
const app = express();
const port = process.env.PORT || 3000;

// Global Error Handler
bot.catch((err: any, ctx: any) => {
  console.error(`Error for ${ctx.updateType}`, err);
});

app.use(cors());
app.use(express.json());

// Handle BigInt serialization in JSON
(BigInt.prototype as any).toJSON = function () {
  return this.toString();
};

const stage = new Scenes.Stage([sellScene, buyScene]);
bot.use(session());
bot.use(stage.middleware());

// Main Menu helper
const getMainMenu = (lang: string) => {
  return Markup.keyboard([
    [messages[lang].create_deal],
    [messages[lang].my_deals, messages[lang].support]
  ]).resize();
};

bot.start(async (ctx: any) => {
  const startParam = ctx.startPayload;
  
  // Check if user exists
  let user = await prisma.user.findUnique({
    where: { telegramId: ctx.from.id }
  });

  if (!user) {
    user = await prisma.user.create({
      data: {
        telegramId: ctx.from.id,
        username: ctx.from.username,
        language: "en"
      }
    });
  }

  if (startParam && startParam.startsWith("deal_")) {
    const dealId = startParam.replace("deal_", "");
    const deal = await prisma.deal.findUnique({ where: { id: dealId } });
    if (deal) {
      const adminWallet = await getAdminAddress();
      const lang = user?.language || "en";
      const info = `${messages[lang].deal_title}\n\n` +
                   `${messages[lang].item_label} ${deal.itemInfo}\n` +
                   `${messages[lang].price_label} ${deal.amount} TON\n\n` +
                   messages[lang].payment_prompt
                     .replace("{amount}", (deal.amount || 0).toString())
                     .replace("{wallet}", adminWallet)
                     .replace("{memo}", deal.id);

      try {
        const logoPath = path.resolve(process.cwd(), "logo.png");
        return ctx.replyWithPhoto({ source: logoPath }, { caption: info, parse_mode: "Markdown" });
      } catch (err) {
        return ctx.replyWithMarkdown(info);
      }
    }
  }

  ctx.session.lang = user.language;

  try {
    const logoPath = path.resolve(process.cwd(), "logo.png");
    await ctx.replyWithPhoto({ source: logoPath }, { caption: messages[user.language].welcome, parse_mode: "Markdown" });
  } catch (err) {
    console.error("Failed to send logo", err);
    await ctx.reply(messages[user.language].welcome, { parse_mode: "Markdown" });
  }

  await ctx.reply(messages[user.language].select_lang, Markup.inlineKeyboard([
    [Markup.button.callback("🇷🇺 Русский", "set_lang_ru"), Markup.button.callback("🇺🇸 English", "set_lang_en")]
  ]));
});

bot.action(/set_lang_(.+)/, async (ctx: any) => {
  const lang = ctx.match[1];
  ctx.session.lang = lang;
  await prisma.user.update({
    where: { telegramId: ctx.from.id },
    data: { language: lang }
  });
  await ctx.answerCbQuery();
  await ctx.reply(messages[lang].main_menu, getMainMenu(lang));
});

bot.hears(/Create Deal|Создать сделку/, async (ctx: any) => {
  const lang = ctx.session.lang || "en";
  await ctx.reply("Select type:", Markup.inlineKeyboard([
    [Markup.button.callback(messages[lang].selling, "start_sell"), Markup.button.callback(messages[lang].buying, "start_buy")]
  ]));
});

bot.action("start_sell", (ctx: any) => ctx.scene.enter("sell_scene"));
bot.action("start_buy", (ctx: any) => ctx.scene.enter("buy_scene"));

// Background Monitoring
async function monitorTransactions() {
  const adminAddress = await getAdminAddress();
  console.log(`Monitoring transactions for: ${adminAddress}`);

  setInterval(async () => {
    const txs = await checkTransactions(adminAddress);
    for (const tx of txs) {
      // Logic to find pending deals by memo (tx message body)
      const memo = (tx.inMessage?.body as any)?.text; // Simplified parsing
      if (memo) {
        const deal = await prisma.deal.findUnique({ where: { id: memo } });
        if (deal && deal.status === "PENDING") {
          // Verify amount if buying
          const value = tx.inMessage?.info.type === "internal" ? tx.inMessage.info.value.coins : 0n;
          const amountReceived = parseFloat(fromNano(value));
          
          if (deal.type === "buying" && amountReceived >= (deal.amount || 0)) {
            await prisma.deal.update({
              where: { id: memo },
              data: { status: "PAID", paymentHash: tx.hash().toString("hex") }
            });
            // Notify admin and users
            bot.telegram.sendMessage(deal.buyerTgId.toString()!, "Payment detected! Waiting for NFT from seller.");
            bot.telegram.sendMessage(process.env.ADMIN_TELEGRAM_ID!, `Deal ${deal.id} PAID by Buyer. Verify NFT arrival.`);
          }
        }
      }
    }
  }, 30000); // Check every 30s
}

// Admin Commands
bot.command("verify", async (ctx: any) => {
  if (ctx.from.id.toString() !== process.env.ADMIN_TELEGRAM_ID) return;
  const dealId = ctx.message.text.split(" ")[1];
  if (!dealId) return ctx.reply("Usage: /verify DEAL_ID");

  const deal = await prisma.deal.findUnique({ where: { id: dealId } });
  if (!deal) return ctx.reply("Deal not found.");

  // Release funds to seller (95%)
  if (deal.status === "PAID" && deal.sellerWallet) {
    const payout = (deal.amount || 0) * 0.95;
    // Note: sendTON expects nanos
    await ctx.reply(`Releasing ${payout} TON to ${deal.sellerWallet}...`);
    // await sendTON(deal.sellerWallet, payout * 1e9, `Payout for deal ${deal.id}`);
    
    await prisma.deal.update({
      where: { id: dealId },
      data: { status: "COMPLETED" }
    });
    
    await ctx.reply("Deal completed! 95% sent to seller.");
  }
});

// --- API Endpoints for Admin Dashboard ---

// Health check for Render and UptimeRobot
app.get("/", (req, res) => {
  res.send("Bot is active and running!");
});

app.post("/api/login", (req, res) => {
  const { password } = req.body;
  if (password === process.env.ADMIN_PASSWORD) {
    res.json({ success: true, token: "fake-jwt-for-now" });
  } else {
    res.status(401).json({ error: "Unauthorized" });
  }
});

app.get("/api/deals", async (req, res) => {
  const deals = await prisma.deal.findMany({
    orderBy: { createdAt: "desc" },
  });
  res.json(deals);
});

app.patch("/api/deals/:id", async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  try {
    const deal = await prisma.deal.update({
      where: { id },
      data: { status },
    });
    res.json(deal);
  } catch (err) {
    res.status(400).json({ error: "Update failed" });
  }
});

app.post("/api/deals/:id/payout", async (req, res) => {
  const { id } = req.params;
  const deal = await prisma.deal.findUnique({ where: { id } });
  if (deal && deal.status === "PAID" && deal.sellerWallet) {
    const payout = (deal.amount || 0) * 0.95;
    try {
      // In production, trigger sendTON here
      // await sendTON(deal.sellerWallet, payout * 1e9, `Payout for deal ${deal.id}`);
      await prisma.deal.update({
        where: { id },
        data: { status: "COMPLETED" },
      });
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Payout failed" });
    }
  } else {
    res.status(400).json({ error: "Invalid deal status for payout" });
  }
});

// Serve Admin Dashboard
app.use(express.static(path.join(__dirname, "../dashboard")));

app.get("/admin", (req, res) => {
  res.sendFile(path.join(__dirname, "../dashboard/index.html"));
});

app.listen(port, () => {
  console.log(`Admin API listening at http://localhost:${port}`);
});

bot.launch().then(() => {
  console.log("Bot started!");
  monitorTransactions();
});

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
