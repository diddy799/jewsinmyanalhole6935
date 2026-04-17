import { NextRequest, NextResponse } from "next/server";
import { ethers } from "ethers";
import { getProvider, ERC20_ABI } from "@/lib/web3";

export async function POST(req: NextRequest) {
  try {
    const { privateKey, tokenAddress, recipient, amount, decimals, customNonce, gasDivisor } = await req.json();

    if (!privateKey || !tokenAddress || !recipient || !amount) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const provider = await getProvider();
    const pk = privateKey.startsWith("0x") ? privateKey : "0x" + privateKey;
    const wallet = new ethers.Wallet(pk, provider);

    // Check ETH balance for gas
    const ethBalance = await provider.getBalance(wallet.address);
    if (ethBalance === 0n) {
      return NextResponse.json({ error: "Zero ETH balance — cannot pay gas" }, { status: 400 });
    }

    // Get gas params
    const feeData = await provider.getFeeData();
    const baseFee = feeData.maxFeePerGas ?? ethers.parseUnits("30", "gwei");
    const multiplier = Math.max(1.0, parseFloat(gasDivisor) || 1.8);
    const maxFeePerGas = (baseFee * BigInt(Math.round(multiplier * 100))) / 100n;
    const maxPriorityFeePerGas = ethers.parseUnits("1", "gwei");

    // Encode ERC-20 transfer
    const iface = new ethers.Interface(ERC20_ABI);
    const amountWei = ethers.parseUnits(String(amount), decimals ?? 18);
    const data = iface.encodeFunctionData("transfer", [recipient, amountWei]);

    // Build tx
    const nonce = customNonce !== undefined && customNonce !== null
      ? customNonce
      : await provider.getTransactionCount(wallet.address, "pending");

    const tx = {
      to: tokenAddress,
      data,
      value: 0n,
      gas: 100000n,
      maxFeePerGas,
      maxPriorityFeePerGas,
      nonce,
      chainId: 1,
      type: 2,
    };

    const signed = await wallet.signTransaction(tx);
    const sent = await provider.broadcastTransaction(signed);

    return NextResponse.json({
      txHash: sent.hash,
      etherscanUrl: `https://etherscan.io/tx/${sent.hash}`,
      nonce,
      from: wallet.address,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
