const imageRoot = "https://safaqat-testing.pages.dev/images/otp-card/";

function artwork(name, alt = "") {
  return `<img src="${imageRoot}${name}.jpg" alt="${alt}" width="100%" style="display:block;width:100%;height:auto;border:0">`;
}

export function phoneAuthorizationCard(code, linkToken) {
  const link = typeof linkToken === "string" && /^[a-f0-9]{64}$/.test(linkToken)
    ? `<a href="https://safaqat-testing.pages.dev/confirm-phone/#${linkToken}" rel="noreferrer noopener" referrerpolicy="no-referrer" style="display:inline-block;color:#ffdc70;font:700 13px/1.4 Arial,sans-serif;text-decoration:underline"><span lang="ar" dir="rtl">تأكيد عبر صفقات</span><br>Confirm on SAFAQAT</a>`
    : "";
  return `<!doctype html>
<html lang="ar">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<style>
@media screen and (max-width:560px) { .safaqat-code { font-size:39px !important; } }
@media screen and (max-width:480px) { .safaqat-code { font-size:30px !important; } }
@media screen and (max-width:360px) { .safaqat-code { font-size:25px !important; } }
</style>
</head>
<body bgcolor="#24082b" style="margin:0;padding:0;background-color:#24082b">
<div style="background-color:#24082b;margin:0;padding:0">
<table role="presentation" dir="ltr" align="center" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#24082b" style="width:100%;max-width:640px;table-layout:fixed;border-collapse:collapse;border-spacing:0;margin:0 auto">
<colgroup><col width="28.45%"><col width="45.55%"><col width="26%"></colgroup>
<tr><td colspan="3">${artwork("top-unframed", "صفقات | SAFAQAT verification code")}</td></tr>
<tr>
<td width="28.45%" style="width:28.45%">${artwork("left-shield")}</td>
<td width="45.55%" align="center" valign="middle" bgcolor="#24082b" style="width:45.55%;background-color:#24082b">
<span style="display:block;margin:0 3px;border:2px solid #ffcc52;border-radius:16px;padding:8px 0;background:#391045;text-align:center">
<span class="safaqat-code" dir="ltr" style="color:#ffdb49;font:900 52px/1 Arial,sans-serif;white-space:nowrap;text-shadow:0 2px 3px #150523">${code}</span>
</span>
</td>
<td width="26%" align="center" valign="middle" bgcolor="#24082b" style="width:26%;background:#24082b;padding:0">${link}</td>
</tr>
<tr><td colspan="3">${artwork("bottom-unframed")}</td></tr>
</table>
</div>
</body>
</html>`;
}
