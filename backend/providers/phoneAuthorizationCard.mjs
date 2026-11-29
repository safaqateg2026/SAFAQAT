const imageRoot = "https://safaqat-testing.pages.dev/images/otp-card/";

function artwork(name, alt = "") {
  return `<img src="${imageRoot}${name}.jpg" alt="${alt}" width="100%" style="display:block;width:100%;height:auto;border:0">`;
}

export function phoneAuthorizationCard(code) {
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
<body style="margin:0;padding:0">
<table role="presentation" dir="ltr" align="center" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#24082b" style="width:100%;max-width:640px;table-layout:fixed;border-collapse:collapse">
<colgroup><col width="28.45%"><col width="36.07%"><col width="35.48%"></colgroup>
<tr><td colspan="3">${artwork("top", "صفقات | SAFAQAT verification code")}</td></tr>
<tr>
<td width="28.45%" style="width:28.45%">${artwork("left")}</td>
<td width="36.07%" align="center" valign="middle" bgcolor="#24082b" background="${imageRoot}code-background.jpg" style="width:36.07%;background-color:#24082b;background-image:url('${imageRoot}code-background.jpg');background-size:100% 100%;background-repeat:no-repeat">
<span class="safaqat-code" dir="ltr" style="color:#ffdb49;font:900 52px/1 Arial,sans-serif;white-space:nowrap;text-shadow:0 2px 3px #150523">${code}</span>
</td>
<td width="35.48%" style="width:35.48%">${artwork("right-instruction", "حدد الرمز لنسخه | Select and copy the code")}</td>
</tr>
<tr><td colspan="3">${artwork("bottom")}</td></tr>
</table>
</body>
</html>`;
}
