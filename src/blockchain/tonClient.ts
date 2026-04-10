import { TonClient, Address, WalletContractV4, internal, fromNano } from "@ton/ton";
import { mnemonicToPrivateKey } from "@ton/crypto";
import dotenv from "dotenv";

dotenv.config();

const network = process.env.NETWORK || "testnet";
const endpoint = network === "testnet" 
  ? "https://testnet.toncenter.com/api/v2/jsonRPC" 
  : "https://toncenter.com/api/v2/jsonRPC";

const client = new TonClient({
  endpoint,
  apiKey: process.env.TONCENTER_API_KEY,
});

export async function getAdminWallet() {
  const mnemonic = process.env.ADMIN_WALLET_MNEMONIC || "";
  if (!mnemonic || mnemonic.includes("word1")) {
    throw new Error("ADMIN_WALLET_MNEMONIC not set in .env");
  }
  const keyPair = await mnemonicToPrivateKey(mnemonic.split(" "));
  const wallet = WalletContractV4.create({
    workchain: 0,
    publicKey: keyPair.publicKey,
  });
  return { wallet, keyPair };
}

export async function getAdminAddress() {
  const envAddr = process.env.ADMIN_WALLET_ADDRESS;
  if (envAddr) return envAddr;
  
  try {
    const { wallet } = await getAdminWallet();
    return wallet.address.toString();
  } catch (err) {
    console.warn("Could not derive admin address from mnemonic, using fallback.");
    return "UQDaJwJeINjTj9z1dSUcFgwhXrshEvCCI0He-rzo0FgqN4Bj"; // Default provided by user earlier
  }
}

export async function checkTransactions(address: string, lastLt?: string) {
  try {
    const transactions = await client.getTransactions(Address.parse(address), {
      limit: 10,
    });
    return transactions;
  } catch (err) {
    console.error("Error fetching transactions:", err);
    return [];
  }
}

export async function sendTON(to: string, amount: number, memo: string) {
  const { wallet, keyPair } = await getAdminWallet();
  const contract = client.open(wallet);
  
  const seqno = await contract.getSeqno();
  await contract.sendTransfer({
    seqno,
    secretKey: keyPair.secretKey,
    messages: [
      internal({
        to: Address.parse(to),
        value: amount.toString(), // amount in nanoTON
        bounce: false,
        body: memo,
      }),
    ],
  });
}
