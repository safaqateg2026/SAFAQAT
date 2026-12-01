import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const artwork = "app/public/images/home-v20261127";
const assets = {
  "mobile/ar/consumer.webp": "683a80d4846d6999debe7ba6ff715ee0a37eaa63f1ceb74532f996e6dab78d35",
  "mobile/ar/courier.webp": "29a2e452efc6b8f3d9f731ba64f9980dcddad796451d15efd0d90b0533ce4134",
  "mobile/ar/download.webp": "931a4e933eb1beb84b0b6df0ae9ba0c3b9c6f0d8d4831bf6ea32e8d5cfb24c51",
  "mobile/ar/guest.webp": "fc45a04834f9a252e5248c07a784d5f467d10b16e338e8f6d39c602b3ecf75de",
  "mobile/ar/merchant.webp": "b3693e072b46f03a45b80e3b53d06d55de0485fd4e380f9e7a2c25b494fac75e",
  "mobile/ar/supplier.webp": "fecefc9c8a1b6cb5078aff442e8392cc6cfd72b107041ae9c2cdc9facebf3d82",
  "mobile/en/consumer.webp": "b7dd1819afb0b98dfad941ef29566a41d953b65b2653bfa1d861ee7dd115c166",
  "mobile/en/courier.webp": "18b4fe47b4d4a51ba9fc57dc6ca230a756d657810b6c392e5ba9e9affdcd0f5d",
  "mobile/en/download.webp": "69d5be44691db6126b158aecf80f26051498a2ba7984e57280f1634fdd0d777b",
  "mobile/en/guest.webp": "6a0a345a29a7bdc26cf3a7019c2f79ca966d9565b81c496995c78c0d51e5f0e5",
  "mobile/en/merchant.webp": "1804acacbb3d3d102d7a146749d5be937274fb6c3fa45e5d3fa1fb1b5a0a9353",
  "mobile/en/supplier.webp": "5f7542adbb8a7ecadad15a58fc51d936f6a5ebf869973b1b12a1014e5bbad3dc",
  "desktop/ar/download.webp": "396e7a3c6b24b9561c682f882d2c52a0a341ffecd80d40b8f4bff8d0d12ad83d",
  "desktop/ar/guest.webp": "7180da2a6473cab25dfcfa857b077a19d5bcc58ef8e1ab97ce0ad5dbc0b56806",
  "desktop/en/download.webp": "75a46fb966ad40ebcd0c21224e523e103001c9889c7e2f23ef51c76b247bfc62",
  "desktop/en/guest.webp": "a5cc73ddb629a256cfe9ee89bc2d4b1b1e61841acbf3c3b2f8e25d7af6212ace",
};

const css = await readFile(resolve(root, "app/src/app/ProductionLandingArtwork.css"), "utf8");
for (const [relativePath, expectedHash] of Object.entries(assets)) {
  const content = await readFile(resolve(root, artwork, relativePath));
  assert.ok(content.length > 12, `${relativePath} is empty or truncated`);
  assert.equal(content.toString("ascii", 0, 4), "RIFF", `${relativePath} is not a WebP`);
  assert.equal(content.toString("ascii", 8, 12), "WEBP", `${relativePath} is not a WebP`);
  assert.equal(createHash("sha256").update(content).digest("hex"), expectedHash,
    `${relativePath} differs from the recovered approved artwork`);
  assert.ok(css.includes(`/images/home-v20261127/${relativePath}`),
    `${relativePath} is not referenced by the production landing styles`);
}

const approvedGeometry = [
  "height:100dvh!important",
  "overflow:clip!important",
  ".safaqat-landing:is([lang=ar],[lang=en]) .safaqat-guest{width:72%!important;height:6%!important;top:55%!important;left:14%!important }",
  ".safaqat-landing:is([lang=ar],[lang=en]) .safaqat-actions [data-role=merchant]{top:61.5%!important;left:1%!important }",
  ".safaqat-landing:is([lang=ar],[lang=en]) .safaqat-actions [data-role=consumer]{top:61.5%!important;left:51%!important }",
  ".safaqat-landing:is([lang=ar],[lang=en]) .safaqat-actions [data-role=supplier]{top:73%!important;left:1%!important }",
  ".safaqat-landing:is([lang=ar],[lang=en]) .safaqat-actions [data-role=courier]{top:73%!important;left:51%!important }",
  ".safaqat-landing:is([lang=ar],[lang=en]) .safaqat-download{width:98%!important;height:13%!important;top:84.5%!important;left:1%!important }",
  ".safaqat-landing[lang=ar] .safaqat-guest{--home-art:url(/images/home-v20261127/desktop/ar/guest.webp)!important }",
  ".safaqat-landing[lang=en] .safaqat-download{--home-art:url(/images/home-v20261127/desktop/en/download.webp)!important }",
];
for (const rule of approvedGeometry) assert.ok(css.includes(rule), `Approved landing layout changed: ${rule}`);

console.log(`Landing artwork integrity and approved-geometry regression passed (${Object.keys(assets).length} assets).`);
