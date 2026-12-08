#!/usr/bin/env bun
// Prints the link the Android app pairs with: the gateway's public URL and the secret. Scan the
// QR with the phone's camera, or copy the link and paste it into the app's settings.
//
//   bun gateway/pair.ts https://bob.tail3b824a.ts.net/t3po
//
// The QR needs `qrencode` (apt install qrencode). Without it, the link alone works.
import { gatewaySecret } from "./secret.ts";

const url = process.argv[2]?.replace(/\/+$/, "");
if (!url || !/^https?:\/\//.test(url)) throw new Error("usage: bun gateway/pair.ts <the gateway's public URL>");
const link = `t3po://pair?gateway=${encodeURIComponent(url)}&secret=${encodeURIComponent(gatewaySecret())}`;
console.log(link);
const qr = Bun.which("qrencode") ? Bun.spawnSync(["qrencode", "-t", "ANSIUTF8", link]) : null;
if (qr?.success) process.stdout.write(qr.stdout);
else console.error("(install qrencode for a QR; the link above pastes into the app's settings)");
