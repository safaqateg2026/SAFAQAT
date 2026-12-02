# Testing workspace archive manifest

Created 2026-12-02 after confirming these historical landing source snapshots are not imported, not active routes, and contain no detected credential patterns.
Archive root is outside the Next.js app root and Pages output. Approved artwork, migrations, local Cloudflare state, deployment records, and other user files were left in place.

## Restore

From the repository root, restore any file by copying its archived path back to the recorded original path. Example:

```sh
cp archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-213503 app/src/app/SafaqatLanding.css.backup-20261122-213503
```

No archived file was deleted; each archived file is byte-for-byte preserved. SHA-256 values are recorded below.

## Archived files

| Original path | Archived path | SHA-256 |
|---|---|---|
| `app/src/app/SafaqatLanding.css.backup-20261122-213503` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-213503` | `4d192402f23cb441e14095d0d3f05beb2d642e06e1afebc4c63ced2bab4736f8` |
| `app/src/app/SafaqatLanding.css.backup-20261122-213937` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-213937` | `9e512333f2942978a65b3a7c06031ebe48dea81a2bbdd72ad6cdf369e8d35b0d` |
| `app/src/app/SafaqatLanding.css.backup-20261122-214511` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-214511` | `369ad1156af9d0b807b346c3b87d2d2ca8f757168835e0db4722846ab45b755a` |
| `app/src/app/SafaqatLanding.css.backup-20261122-222217` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-222217` | `fdac5cfa6ea2fcc43bebef51e1d740d459468b1c88e20e6c3de3d19489051304` |
| `app/src/app/SafaqatLanding.css.backup-20261122-223527` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-223527` | `327663e685939552df54477abf59637166780a8307e4c133f8fef25f21822d3d` |
| `app/src/app/SafaqatLanding.css.backup-20261122-223950` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-223950` | `92580ca73e19fd5c681078b121c9574a78968368419de52f4d0f040d9404b167` |
| `app/src/app/SafaqatLanding.css.backup-20261122-224854` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-224854` | `a2ce239d1920afc3bf284817f02c4828a167a9e09758a4fb7896ffd6d9b42038` |
| `app/src/app/SafaqatLanding.css.backup-20261122-225309` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-225309` | `32b9d02adb6cd53402717eecf5a5adcf3bd2b8d11e96f299aeede9acc5fae770` |
| `app/src/app/SafaqatLanding.css.backup-20261122-225649` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-225649` | `32b9d02adb6cd53402717eecf5a5adcf3bd2b8d11e96f299aeede9acc5fae770` |
| `app/src/app/SafaqatLanding.css.backup-20261122-231148` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-231148` | `c03b9ce70b8497d25aef383b742b322a3305eb93eb99396f5d7ffbb426ea2a01` |
| `app/src/app/SafaqatLanding.css.backup-20261122-232422` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-232422` | `1ff463fad47841fe8502c8628b6518b001798461d6fb239da844fbd9383966d9` |
| `app/src/app/SafaqatLanding.css.backup-20261122-232656` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-232656` | `87184e84e7105c699f8753641a8d541442f9056a88e286c7616b6b6d410b8b41` |
| `app/src/app/SafaqatLanding.css.backup-20261122-233152` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-233152` | `72ac2bdafdfa3ec2089535f611d5e4c06e40db4dbb17ac06ff47e2825e8ddb32` |
| `app/src/app/SafaqatLanding.css.backup-20261122-233738` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-233738` | `864dd6a7a83066ba1eb0c172098f1fe2f5ff600596d33427201cfddf4e81871c` |
| `app/src/app/SafaqatLanding.css.backup-20261122-235031` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261122-235031` | `7f92a6041a4d103b731444aebb24d923653d82701db582e46b3dd2a4bb191e8c` |
| `app/src/app/SafaqatLanding.css.backup-20261123-001532` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261123-001532` | `cb3e5a8a4e39ff46248dc6affd9db31b50dcef7a1ad1f907defb2186fe4c7344` |
| `app/src/app/SafaqatLanding.css.backup-20261123-002659` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261123-002659` | `64f411aec76c8ee329473d593430e0b6de695575db43aaf237eeb0c9cf02513e` |
| `app/src/app/SafaqatLanding.css.backup-20261123-003115` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.backup-20261123-003115` | `3309d52bb2533864e02a9aa6a4844b391af789159d385b7865ca08aa3dd08a7d` |
| `app/src/app/SafaqatLanding.css.before-adaptive` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.before-adaptive` | `66bea96d3b892bb6f501b10f30012d07d0c33d20b8cb5ab54f7e99bba71d02cf` |
| `app/src/app/SafaqatLanding.css.before-fullscreen` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.before-fullscreen` | `6c0d869af0a8b6d1c831393b4bf95bb8d58935765a35c7ab182e347a5fa8e692` |
| `app/src/app/SafaqatLanding.css.before-responsive` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.before-responsive` | `7424181d6d2ba6cdeec003c5eca7706d976cae09011ded0bec4aabeb74bd7686` |
| `app/src/app/SafaqatLanding.css.pre-clean` | `archive/testing-workspace/app/src/app/SafaqatLanding.css.pre-clean` | `474e005a5bedcffa069ce944eac0c43d4eba035c2422bb568b99647183f05eda` |
| `app/src/app/SafaqatLanding.tsx.backup-20261122-224854` | `archive/testing-workspace/app/src/app/SafaqatLanding.tsx.backup-20261122-224854` | `80a84659dc2635e4f241a9fb5a2f8efd6c5ebc7b9a7473dac8f878b6712aae85` |
| `app/src/app/SafaqatLanding.tsx.backup-20261122-225309` | `archive/testing-workspace/app/src/app/SafaqatLanding.tsx.backup-20261122-225309` | `aa1d0620439e8ae4cb923200d058136fd2711a720a2864a8877d44a7ab59d40b` |
| `app/src/app/SafaqatLanding.tsx.backup-20261122-231148` | `archive/testing-workspace/app/src/app/SafaqatLanding.tsx.backup-20261122-231148` | `aa1d0620439e8ae4cb923200d058136fd2711a720a2864a8877d44a7ab59d40b` |
| `app/src/app/SafaqatLanding.tsx.before-adaptive` | `archive/testing-workspace/app/src/app/SafaqatLanding.tsx.before-adaptive` | `272fd7bc1376e193715289fafdb544b7e1f13c9674f8f10dd7cfe4fdc220d661` |
| `app/src/app/page.backup.tsx` | `archive/testing-workspace/app/src/app/page.backup.tsx` | `b9d81f547e2e29e8e066eeb8dbe0672bb012d9490d8a8f49a2ef5f54fba75230` |
| `app/src/app/page.before-responsive.tsx.backup` | `archive/testing-workspace/app/src/app/page.before-responsive.tsx.backup` | `3935cc8e90d4e338ebcd782d79dd4c266c3213e23cd5f12e623cad3272098542` |

## Duplicate content

These files are byte-identical; each copy remains separately archived:
- `app/src/app/SafaqatLanding.css.backup-20261122-225309`, `app/src/app/SafaqatLanding.css.backup-20261122-225649`
- `app/src/app/SafaqatLanding.tsx.backup-20261122-225309`, `app/src/app/SafaqatLanding.tsx.backup-20261122-231148`

## Classification

- The files were timestamped or named as backups/pre-change snapshots and were not referenced by active source, route, import, or deployment configuration.
- `page.backup.tsx` was only a TypeScript input; it was not an App Router route or imported module.
- No packages, active routes, runtime assets, database migrations, credentials, or subscriber records were moved.
