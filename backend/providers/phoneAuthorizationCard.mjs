export function phoneAuthorizationCard(code, linkToken, origin) {
  const imageRoot = origin + "/images/otp-card/";
  function artwork(name, alt = "") {
    return `<img src="${imageRoot}${name}.jpg?v=approved-3" alt="${alt}" width="100%" style="display:block;width:100%;height:auto;border:0">`;
  }
  const link = typeof linkToken === "string" && /^[a-f0-9]{64}$/.test(linkToken)
    ? `<a href="${origin}/confirm-phone/#${linkToken}" rel="noreferrer noopener" referrerpolicy="no-referrer" style="display:inline-block;color:#ffdc70;font:700 13px/1.4 Arial,sans-serif;text-decoration:underline"><span lang="ar" dir="rtl">تأكيد عبر صفقات</span><br>Confirm on SAFAQAT</a>`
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
<div aria-hidden="true" style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px">رمز التحقق صالح لمدة دقيقتين · Your code is valid for 2 minutes</div>
<div style="background-color:#24082b;margin:0;padding:0">
<table role="presentation" dir="ltr" align="center" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#24082b" style="width:100%;max-width:640px;table-layout:fixed;border-collapse:collapse;border-spacing:0;margin:0 auto">
<tr><td colspan="2" style="padding:0;font-size:0;line-height:0">${artwork("top-unframed", "صفقات | SAFAQAT verification code")}</td></tr>
<tr>
<td width="28%" style="width:28%;padding:0;font-size:0;line-height:0">${artwork("left-shield")}</td>
<td width="72%" align="center" valign="middle" bgcolor="#24082b" style="width:72%;background-color:#24082b">
<span style="display:block;margin:0 3px;border:2px solid #ffcc52;border-radius:16px;padding:8px 0;background:#391045;text-align:center">
<span class="safaqat-code" dir="ltr" style="color:#ffdb49;font:900 52px/1 Arial,sans-serif;white-space:nowrap;text-shadow:0 2px 3px #150523">${code}</span>
</span>
</td>
</tr>
${link ? `<tr><td colspan="2" align="center" bgcolor="#24082b" style="padding:8px 10px;text-align:center">${link}</td></tr>` : ""}
<tr><td colspan="2" style="padding:0;font-size:0;line-height:0">${artwork("bottom-unframed")}</td></tr>
</table>
</div>
</body>
</html>`;
}
