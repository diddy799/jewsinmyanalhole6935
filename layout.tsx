import { NextRequest, NextResponse } from "next/server";
import { ethers } from "ethers";
import { getProvider } from "@/lib/web3";

export async function POST(req: NextRequest) {
  try {
    const { privateKey } = await req.json();
    if (!privateKey) return NextResponse.json({ error: "No private key" }, { status: 400 });

    const provider = await getProvider();
    const wallet = new ethers.Wallet(privateKey.startsWith("0x") ? privateKey : "0x" + privateKey);
    const balance = await provider.getBalance(wallet.address);

    return NextResponse.json({
      address: wallet.address,
      balance: ethers.formatEther(balance),
      balanceWei: balance.toString(),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
