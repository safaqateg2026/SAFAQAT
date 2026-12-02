"use client";

import { FormEvent, ReactNode, useEffect, useState } from "react";
import "./owner-administration.css";

type Section = "subscribers" | "permissions" | "statistics" | "security" | "settings" | "catalog" | "storage" | "infrastructure" | "memberships";
type ModuleStatus = "available" | "development" | "locked";
type OwnerTool = { id: string; title: string; english: string; icon: string; status: ModuleStatus; section?: Section; detail?: string; children?: OwnerTool[]; navigationTarget?: string };
type OwnerModule = { id: string; title: string; english: string; icon: string; status: ModuleStatus; section?: Section; detail?: string; tools: OwnerTool[] };
type TestSubscriber = { id: string; role: string; displayName: string; state: "active" | "suspended"; createdAt: number; updatedAt: number };
type Company = { id: string; name: string; state: "draft" | "archived"; createdAt: number; updatedAt: number };
type Category = Company;
type Product = { id: string; companyId: string; categoryId: string; name: string; description: string; unitLabel: string; state: "draft" | "archived"; createdAt: number; updatedAt: number };
type Catalog = { companies: Company[]; categories: Category[]; products: Product[]; publication: string };
type Grant = { permission: string; label: string; granted: boolean };
type ApiData = Record<string, unknown>;
type LearningRecommendation = { reference: string; signalKey: "smtp_delivery" | "database_integrity"; recommendationKey: string; windowStart: number; windowEnd: number; evidenceCount: number; learningState: string; feedback: { total: number; successRate: number | null; repeatWarning: boolean } };

const tool = (id: string, title: string, english: string, icon: string, status: ModuleStatus, section?: Section, detail?: string, children?: OwnerTool[]): OwnerTool => ({ id, title, english, icon, status, section, detail, children });
const toolReference = (id: string, title: string, english: string, icon: string, status: ModuleStatus, navigationTarget: string, detail?: string): OwnerTool => ({ ...tool(id, title, english, icon, status, undefined, detail), navigationTarget });
const moduleItem = (id: string, title: string, english: string, icon: string, status: ModuleStatus, tools: OwnerTool[], section?: Section, detail?: string): OwnerModule => ({ id, title, english, icon, status, tools, section, detail });
function toolMatches(item: OwnerTool, query: string): boolean {
  return `${item.title} ${item.english}`.toLocaleLowerCase().includes(query) || Boolean(item.children?.some(child => toolMatches(child, query)));
}
const modules: OwnerModule[] = [
  moduleItem("dashboard", "لوحة المعلومات", "Dashboard", "⌂", "available", [
    tool("dashboard-overview", "ملخص النظام", "System overview", "▦", "available", "statistics"),
    tool("dashboard-activity", "النشاط الإداري", "Administrative activity", "◷", "development"),
    toolReference("dashboard-capacity", "مركز الأداء", "Performance Center", "◉", "development", "infrastructure-performance-center", "إحالة إلى مركز الأداء الأساسي؛ لا توجد أداة أو قياسات مكررة."),
  ], "statistics"),
  moduleItem("subscribers", "المشتركون", "Subscribers", "♙", "available", [
    tool("subscribers-test-fixtures", "سجلات اختبار معزولة", "Isolated test records", "▧", "available", "subscribers", "بيانات اصطناعية معزولة فقط؛ لا تُعرض سجلات المشتركين الحقيقية."),
    tool("subscribers-verification", "حالة التحقق", "Verification status", "✓", "locked", undefined, "عرض بيانات المشتركين مؤجل حتى اكتمال الموافقات القانونية."),
    tool("subscribers-memberships", "سجلات العضوية", "Membership records", "♛", "locked"),
    tool("subscribers-export", "تصدير السجلات", "Record export", "⇩", "locked"),
  ], "subscribers", "بيانات اصطناعية معزولة فقط؛ لا تُعرض سجلات المشتركين الحقيقية."),
  moduleItem("administrators", "المديرون والصلاحيات", "Administrators and permissions", "⚿", "available", [
    tool("administrators-role-grants", "الأدوار والصلاحيات", "Roles and permissions", "⚿", "available", "permissions"),
    toolReference("administrators-access-review", "مراجعة الوصول", "Access review", "✓", "available", "administrators-role-grants"),
    toolReference("administrators-change-history", "سجل تغييرات الصلاحيات", "Permission change history", "◷", "available", "security-audit-log"),
  ], "permissions"),
  moduleItem("catalog", "كتالوج المنتجات", "Product catalog", "▤", "available", [
    toolReference("catalog-companies", "الشركات", "Companies", "▦", "available", "catalog-products"),
    toolReference("catalog-categories", "التصنيفات", "Categories", "▤", "available", "catalog-products"),
    tool("catalog-products", "إدارة الكتالوج", "Catalog management", "▣", "available", "catalog"),
    tool("catalog-publication", "مراجعة النشر", "Publication review", "⇧", "locked"),
  ], "catalog"),
  moduleItem("storefronts", "واجهات المتاجر", "Storefronts", "▣", "development", [
    tool("storefront-directory", "دليل الواجهات", "Storefront directory", "▣", "development"),
    tool("storefront-review", "مراجعة العرض", "Storefront review", "✓", "development"),
    tool("storefront-branding", "إعدادات المظهر", "Appearance settings", "✦", "development"),
  ]),
  moduleItem("orders", "الطلبات", "Orders", "▧", "locked", [
    tool("orders-search", "البحث في الطلبات", "Order search", "⌕", "locked"),
    tool("orders-lifecycle", "حالات الطلب", "Order lifecycle", "↻", "locked"),
    tool("orders-split", "طلبات الموردين", "Supplier orders", "⇄", "locked"),
    tool("orders-review", "مراجعة الطلبات", "Order review", "✓", "locked"),
  ], undefined, "الطلبات التجارية متوقفة حتى اعتماد متطلبات التشغيل والقانون."),
  moduleItem("flash-deals", "العروض السريعة", "Flash deals", "✦", "development", [
    tool("flash-deals-builder", "منشئ الحملات", "Campaign builder", "✦", "development"),
    tool("flash-deals-schedule", "الجدولة", "Scheduling", "◷", "development"),
    tool("flash-deals-eligibility", "قواعد الأهلية", "Eligibility rules", "✓", "development"),
    tool("flash-deals-results", "نتائج العروض", "Deal results", "▥", "development"),
  ]),
  moduleItem("sales-representatives", "مندوبو مبيعات الشركات", "Company sales representatives", "♧", "development", [
    tool("sales-representatives-directory", "دليل المندوبين", "Representative directory", "♧", "development"),
    tool("sales-representatives-assignment", "توزيع الشركات", "Company assignments", "⇄", "development"),
    tool("sales-representatives-coverage", "نطاق التغطية", "Coverage areas", "⌖", "development"),
    tool("sales-representatives-performance", "متابعة الأداء", "Performance review", "▥", "development"),
  ]),
  moduleItem("delivery", "التوصيل", "Delivery", "➤", "locked", [
    tool("delivery-coverage", "نطاقات التوصيل", "Delivery coverage", "⌖", "locked"),
    tool("delivery-assignments", "تعيين الشحنات", "Shipment assignments", "⇄", "locked"),
    tool("delivery-tracking", "متابعة التسليم", "Delivery tracking", "◷", "locked"),
    tool("delivery-device-diagnostics", "تشخيص أجهزة التوصيل", "Courier device diagnostics", "⌕", "locked"),
  ], undefined, "خدمة التوصيل مقفلة حتى اعتماد قواعدها القانونية والتشغيلية."),
  moduleItem("finance", "المالية", "Finance", "¤", "locked", [
    tool("finance-ledger", "دفتر الحركات", "Ledger", "▤", "locked"),
    tool("finance-commissions", "العمولات", "Commissions", "٪", "locked"),
    tool("finance-settlements", "التسويات", "Settlements", "⇄", "locked"),
    tool("finance-reconciliation", "المطابقة المالية", "Reconciliation", "✓", "locked"),
  ], undefined, "الخدمات المالية والمعاملات غير مفعلة."),
  moduleItem("advertising", "الإعلانات", "Advertising", "◉", "development", [
    tool("advertising-campaigns", "الحملات", "Campaigns", "◉", "development"),
    tool("advertising-placement", "مواضع العرض", "Placements", "▦", "development"),
    tool("advertising-approvals", "مراجعة الإعلانات", "Ad review", "✓", "development"),
    tool("advertising-reporting", "تقارير الإعلانات", "Advertising reports", "▥", "development"),
  ]),
  moduleItem("notifications", "الإشعارات", "Notifications", "◌", "development", [
    tool("notifications-templates", "قوالب الرسائل", "Message templates", "▤", "development"),
    tool("notifications-delivery", "حالة الإرسال", "Delivery status", "➤", "development"),
    tool("notifications-preferences", "تفضيلات الإشعار", "Notification preferences", "⚙", "development"),
  ]),
  moduleItem("memberships", "العضويات", "Memberships", "♛", "available", [
    tool("memberships-owner-card", "بطاقة عضوية المالك", "Owner membership card", "♛", "available", "memberships", "يعرض هذا القسم عضوية المالك فقط."),
    tool("memberships-subscriber-search", "البحث عن العضويات", "Membership search", "⌕", "locked"),
    tool("memberships-tiers", "مستويات العضوية", "Membership tiers", "▤", "development"),
    tool("memberships-history", "سجل العضويات", "Membership history", "◷", "locked"),
  ], "memberships", "يعرض هذا القسم عضوية المالك فقط."),
  moduleItem("disputes", "النزاعات", "Disputes", "⚖", "locked", [
    tool("disputes-case-queue", "قائمة الحالات", "Case queue", "▧", "locked"),
    tool("disputes-evidence", "مراجعة الأدلة", "Evidence review", "⌕", "locked"),
    tool("disputes-decisions", "القرارات", "Resolutions", "✓", "locked"),
    tool("disputes-appeals", "الاعتراضات", "Appeals", "↶", "locked"),
  ], undefined, "معالجة النزاعات التجارية متوقفة مع خدمات الطلبات."),
  moduleItem("support", "دعم العملاء", "Customer support", "؟", "development", [
    tool("support-inbox", "صندوق الدعم", "Support inbox", "▣", "development"),
    tool("support-knowledge", "مركز المساعدة", "Help center", "؟", "development"),
    toolReference("support-remote-assistance", "مساعدة عن بُعد بموافقة المستخدم", "Consent-based remote support", "⌖", "locked", "pos-remote-support", "إحالة إلى الأداة الأساسية المقفلة؛ لا توجد خدمة تحكم عن بُعد."),
    tool("support-escalations", "التصعيد", "Escalations", "⇧", "development"),
  ]),
  moduleItem("analytics", "التحليلات", "Analytics", "▥", "development", [
    tool("analytics-adoption", "الاستخدام", "Adoption", "▥", "development"),
    tool("analytics-performance", "الأداء", "Performance", "◉", "development"),
    tool("analytics-geography", "التوزيع الجغرافي", "Geographic distribution", "⌖", "development"),
    tool("analytics-export", "تصدير التقارير", "Report export", "⇩", "development"),
    tool("analytics-smart-search", "البحث الذكي", "Smart search", "⌕", "development", undefined, "قيد التخطيط؛ لن يبحث في بيانات خاصة قبل تحقق صلاحيات المصدر."),
  ]),
  moduleItem("cloud-pos", "نقاط البيع السحابية", "Cloud POS", "▣", "development", [
    tool("pos-overview", "ملخص نقاط البيع", "POS overview", "▣", "development"),
    tool("pos-device-registry", "سجل الأجهزة", "Device registry", "▤", "development"),
    tool("pos-device-diagnostics", "تشخيص الأجهزة", "Device diagnostics", "⌕", "development"),
    tool("pos-register-configuration", "إعدادات نقطة البيع", "Register configuration", "⚙", "development"),
    tool("pos-cash-drawer", "إعداد درج النقدية", "Cash drawer setup", "¤", "development"),
    tool("pos-shifts", "الورديات", "Shifts", "◷", "development"),
    tool("pos-staff-access", "صلاحيات الموظفين", "Staff access", "♙", "development"),
    tool("pos-product-sync", "مزامنة المنتجات", "Product sync", "↻", "development"),
    tool("pos-barcode-scanner", "قارئ الباركود", "Barcode scanner", "▥", "development"),
    tool("pos-receipt-printer", "طابعة الإيصالات", "Receipt printer", "▤", "development"),
    tool("pos-network-health", "الاتصال والعمل دون إنترنت", "Network and offline status", "◉", "development"),
    tool("pos-offline-queue", "قائمة العمليات غير المتصلة", "Offline queue", "▧", "development"),
    tool("pos-cash-sales", "مبيعات النقدية", "Cash sales", "¤", "development"),
    tool("pos-sync-monitor", "مراقبة المزامنة", "Sync monitor", "↻", "development"),
    tool("pos-sync-conflicts", "حل تعارضات المزامنة", "Sync conflicts", "⚖", "development"),
    tool("pos-cash-reconciliation", "مطابقة النقدية", "Cash reconciliation", "✓", "development"),
    tool("pos-cash-movements", "سجل حركة النقدية", "Cash movement log", "◷", "development"),
    tool("pos-remote-support", "الدعم عن بُعد بموافقة المستخدم", "Consent-based remote support", "⌖", "locked", undefined, "معطل حتى تنفيذ موافقة صريحة وتفويض مؤقت ومسجل؛ لا يوجد تحكم عن بُعد."),
  ]),
  moduleItem("geography", "التوزيع الجغرافي", "Geographic distribution", "⌖", "development", [
    tool("geography-governorates", "المحافظات والمناطق", "Governorates and areas", "⌖", "development"),
    tool("geography-coverage", "تغطية الخدمات", "Service coverage", "▦", "development"),
    tool("geography-location-quality", "جودة بيانات الموقع", "Location quality", "✓", "development"),
    tool("geography-distance-rules", "قواعد المسافة", "Distance rules", "↔", "development"),
  ]),
  moduleItem("security", "الأمان", "Security", "⚿", "available", [
    tool("security-audit-log", "سجل التدقيق", "Audit log", "◷", "available", "security"),
    toolReference("security-sessions", "الجلسات وإدارتها", "Sessions", "♙", "available", "security-audit-log"),
    toolReference("security-session-revoke", "إبطال الجلسات الأخرى", "Revoke other sessions", "⊘", "available", "security-audit-log"),
    toolReference("security-access-events", "أحداث الوصول", "Access events", "⌕", "available", "security-audit-log"),
    tool("security-cyber-defense-center", "مركز الدفاع السيبراني", "Cyber Defense Center", "⛨", "development", undefined,
      "قائمة أدوات أمنية مخططة. الأدوات غير المنفذة معطلة ولا تعرض قياسات أو نتائج غير متحققة.", [
        tool("cyber-asvs-control-map", "خريطة ضوابط OWASP ASVS 5.0 L2", "ASVS 5.0 L2 control map", "▤", "development"),
        tool("cyber-csp-headers", "سياسة المحتوى وترويسات الأمان", "CSP and security headers", "⌑", "development"),
        tool("cyber-identity-mfa", "مراجعة MFA واسترداد الحساب", "MFA and account recovery", "⚿", "development"),
        toolReference("cyber-session-controls", "إدارة الجلسات", "Session controls", "♙", "available", "security-audit-log"),
        tool("cyber-api-validation", "تحقق API وحدود الطلبات", "API validation and limits", "✓", "development"),
        tool("cyber-abuse-protection", "مقاومة الإساءة وإعادة التشغيل", "Abuse and replay protection", "⊘", "development"),
        tool("cyber-dependency-scan", "فحص الاعتماديات وSBOM", "Dependency scan and SBOM", "▦", "development"),
        tool("cyber-secret-scan", "فحص الأسرار", "Secret scanning", "◉", "development"),
        tool("cyber-source-scan", "فحص الشيفرة والبنية", "Source and configuration scans", "⌕", "development"),
        tool("cyber-release-integrity", "سلامة CI/CD وموافقات الإصدار", "CI/CD and release approvals", "✓", "development"),
        tool("cyber-database-isolation", "عزل قواعد البيانات والتشفير", "Database isolation and encryption", "▤", "development"),
        tool("cyber-recovery-validation", "اختبار النسخ والاستعادة", "Backup and recovery verification", "↶", "development"),
        tool("cyber-audit-integrity", "سلامة سجل التدقيق", "Tamper-resistant audit logs", "◷", "development"),
        tool("cyber-financial-integrity", "نزاهة العمليات المالية وIdempotency", "Financial integrity and idempotency", "¤", "locked", undefined, "مقفل ما دامت الخدمات المالية غير مفعلة؛ لا توجد معاملات في هذه الوحدة."),
        tool("cyber-pos-consent-support", "موافقة الدعم عن بُعد لنقاط البيع", "POS remote-support consent", "⌖", "locked", undefined, "مقفل حتى تنفيذ موافقة صريحة مؤقتة قابلة للإلغاء وتسجيل كامل للجلسة."),
        tool("cyber-security-monitoring", "مراقبة وتنبيهات أمنية موثقة", "Security monitoring and alerts", "◴", "development"),
        tool("cyber-incident-response", "الاستجابة للحوادث", "Incident response", "⚑", "development"),
        tool("cyber-regression-tests", "اختبارات الأمان الإلزامية", "Mandatory security regression tests", "✓", "development"),
        toolReference("cyber-security-events", "سجل أحداث الأمان الحالي", "Current security events", "◷", "available", "security-audit-log"),
        tool("cyber-privacy-controls", "ضوابط الخصوصية وتقليل البيانات", "Privacy controls and data minimization", "◈", "development"),
        tool("cyber-fraud-prevention", "منع الاحتيال", "Fraud prevention", "⛨", "locked", undefined, "مقفل حتى اعتماد وتشغيل الخدمات التجارية وضوابط مكافحة الاحتيال."),
      ]),
  ], "security"),
  moduleItem("infrastructure", "البنية التحتية", "Infrastructure", "▦", "available", [
    tool("infrastructure-runtime", "نظرة تشغيلية عامة", "Runtime and infrastructure overview", "◉", "available", "infrastructure"),
    toolReference("infrastructure-database", "صحة قاعدة البيانات", "Database health", "▤", "available", "infrastructure-runtime"),
    toolReference("infrastructure-storage", "استخدام التخزين", "Storage usage", "▧", "available", "infrastructure-runtime"),
    tool("infrastructure-capacity", "مراقبة السعة", "Capacity monitoring", "◴", "development", undefined, "لا تعرض حدودًا أو تنبيهات حتى إعداد عتبات موثقة وقياسات فعلية."),
    tool("infrastructure-performance-center", "مركز الأداء", "Performance Center", "◉", "development", undefined, "يتطلب مؤشرات موثقة مع المصدر والعينة والوقت؛ لا تُعرض بيانات تقديرية."),
    tool("infrastructure-noc", "مركز عمليات الشبكة", "Network Operations Center", "⌘", "development", undefined, "هيكل تشغيلي فقط؛ الحالات والتنبيهات غير متاحة حتى توصيل قياسات موثقة.", [
      toolReference("noc-service-health", "حالة الخدمات", "Service health", "◉", "available", "infrastructure-runtime"),
      toolReference("noc-database-health", "صحة قاعدة البيانات", "Database health", "▤", "available", "infrastructure-runtime"),
      toolReference("noc-storage-health", "استخدام التخزين", "Storage usage", "▧", "available", "infrastructure-runtime"),
      tool("noc-observability", "المراقبة التشغيلية", "Operational observability", "◴", "development"),
      tool("noc-incident-management", "إدارة الحوادث", "Incident management", "⚠", "development"),
      tool("noc-alert-rules", "قواعد الإنذار", "Alert rules", "◉", "development"),
      tool("noc-early-warning", "الإنذار المبكر", "Early warning", "◷", "development"),
      tool("noc-fault-isolation", "عزل الأعطال", "Fault isolation", "⊘", "development"),
      tool("noc-safe-self-healing", "المعالجة الذاتية الآمنة", "Safe self-healing", "↻", "locked", undefined, "مقفلة حتى وجود إجراء قابل للعكس ومحدود ومختبر ومصرح به."),
      tool("noc-maintenance-windows", "نوافذ الصيانة", "Maintenance windows", "◷", "development"),
      tool("noc-capacity-forecast", "توقع السعة", "Capacity forecast", "◴", "development"),
      tool("noc-runbooks", "أدلة التشغيل", "Operations runbooks", "▤", "development"),
    ]),
    tool("infrastructure-backup-verification", "التحقق من النسخ الاحتياطية", "Backup verification", "✓", "development"),
    tool("infrastructure-disaster-recovery", "التعافي من الكوارث", "Disaster recovery", "↶", "development"),
    tool("infrastructure-capacity-forecast", "توقعات السعة", "Capacity forecasting", "◴", "development"),
    tool("infrastructure-finops-usage", "استخدام الموارد والتكلفة", "Cloud usage and FinOps", "¤", "development"),
    tool("infrastructure-finops-forecast", "توقع التكلفة", "Cloud cost forecast", "▥", "development"),
    tool("infrastructure-queue-operations", "تشغيل قوائم المهام", "Background queue operations", "▧", "development"),
    tool("infrastructure-queue-retry-controls", "حدود إعادة المحاولة", "Bounded retry controls", "↻", "development"),
    tool("infrastructure-data-integrity", "سلامة البيانات", "Data integrity", "✓", "development"),
    tool("infrastructure-idempotency-monitor", "مراقبة منع التكرار", "Idempotency monitoring", "⊘", "development"),
    tool("infrastructure-load-test-sandbox", "اختبار ضغط معزول", "Isolated load testing", "⌘", "development", undefined, "لا يبدأ اختبارًا قبل تجهيز بيئة اصطناعية محدودة ومعزولة."),
    tool("infrastructure-sandbox-environments", "بيئات الاختبار المعزولة", "Sandbox environments", "▧", "development"),
    tool("infrastructure-as-code", "إدارة البنية كتعريفات", "Infrastructure as code", "▤", "development"),
    tool("infrastructure-workload-isolation", "عزل أحمال الخدمات", "Workload isolation", "▦", "development"),
    tool("infrastructure-resource-efficiency", "كفاءة الموارد", "Resource efficiency", "◴", "development"),
  ], "infrastructure"),
  moduleItem("archive", "الأرشيف", "Archive", "▤", "locked", [
    tool("archive-search", "البحث في الأرشيف", "Archive search", "⌕", "locked"),
    tool("archive-manifest", "فهرس الاستعادة", "Restoration manifest", "▤", "locked"),
    tool("archive-retention", "سياسات الاحتفاظ", "Retention controls", "◷", "locked"),
    tool("archive-restore", "طلب استعادة", "Restore request", "↶", "locked"),
  ], undefined, "الوصول إلى بيانات وأدلة المشتركين مقيد حتى اكتمال الموافقات القانونية."),
  moduleItem("policies", "السياسات والتراخيص", "Policies and licenses", "▤", "locked", [
    tool("policies-documents", "وثائق السياسات", "Policy documents", "▤", "locked"),
    tool("policies-approvals", "سجل الاعتمادات", "Approvals", "✓", "locked"),
    tool("policies-versions", "إصدارات السياسات", "Policy versions", "◷", "locked"),
    tool("policies-licenses", "سجل التراخيص", "License register", "▣", "locked"),
  ], undefined, "النشر والإدارة مقيدان حتى اعتماد السياسات والمتطلبات القانونية."),
  moduleItem("settings", "إعدادات المنصة", "Platform settings", "⚙", "available", [
    tool("settings-services", "حالة الخدمات", "Service status", "◉", "available", "settings"),
    toolReference("settings-readonly-config", "إعدادات للقراءة فقط", "Read-only configuration", "▤", "available", "settings-services"),
    tool("settings-feature-gates", "بوابات الخدمات والخصائص", "Feature flags and service gates", "⊘", "locked", undefined, "تظل بوابات التسجيل والخدمات كما هي ولا يمكن تعديلها من هذه الواجهة."),
    tool("settings-release-info", "معلومات الإصدار", "Release information", "◷", "development"),
    tool("settings-api-version-registry", "إصدارات واجهات API", "API version registry", "▤", "development"),
    tool("settings-release-management", "إدارة الإصدارات", "Release management", "◷", "development"),
    tool("settings-accessibility-review", "مراجعة سهولة الوصول", "Accessibility review", "♿", "development"),
  ], "settings"),
  moduleItem("ai-assistant", "المساعد الذكي", "AI assistant", "✧", "development", [
    tool("ai-assistant-workspace", "مساحة المساعد", "Assistant workspace", "✧", "development"),
    tool("ai-assistant-knowledge", "مصادر المعرفة", "Knowledge sources", "▤", "development"),
    tool("ai-assistant-activity", "سجل الاستخدام", "Usage log", "◷", "development"),
    tool("ai-assistant-governance", "الخصوصية والحوكمة", "Privacy and governance", "⚿", "locked"),
  ]),
];
function findToolTarget(id: string): { module: OwnerModule; tool: OwnerTool } | undefined {
  function visit(module: OwnerModule, items: OwnerTool[]): { module: OwnerModule; tool: OwnerTool } | undefined {
    for (const item of items) {
      if (item.id === id) return { module, tool: item };
      const nested = item.children ? visit(module, item.children) : undefined;
      if (nested) return nested;
    }
    return undefined;
  }
  for (const ownerModule of modules) {
    const found = visit(ownerModule, ownerModule.tools);
    if (found) return found;
  }
  return undefined;
}
const statusLabels: Record<ModuleStatus, string> = { available: "متاح", development: "قيد التطوير", locked: "مقفل" };
const roles = [
  ["consumer", "مستهلك"], ["merchant", "تاجر"], ["supplier", "مورد"],
  ["courier", "مندوب توصيل"], ["sales_representative", "مندوب مبيعات شركات"], ["factory", "مصنع"],
];

async function requestJson(path: string, method = "GET", body?: Record<string, unknown>) {
  const response = await fetch(path, {
    method, cache: "no-store", credentials: "same-origin",
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({})) as ApiData;
  if (!response.ok) throw new Error(response.status === 401 ? "انتهت جلسة المالك. سجّل الدخول مجددًا." :
    response.status === 403 ? "يتطلب هذا الإجراء جلسة مالك موثقة ومكتملة MFA." :
      response.status === 409 ? "تعذر حفظ التغيير؛ ربما تغيرت الحالة. حدّث القسم وأعد المحاولة." : "تعذر إكمال الطلب.");
  return data;
}

function objectArray<T>(data: ApiData | null, key: string): T[] {
  return data && Array.isArray(data[key]) ? data[key] as T[] : [];
}

export default function OwnerAdministration({ membershipNumber, ownerMfaVerified, testFixturesEnabled = false }: { membershipNumber: string; ownerMfaVerified: boolean; testFixturesEnabled?: boolean }) {
  const [section, setSection] = useState<Section | null>("statistics");
  const [activeModuleId, setActiveModuleId] = useState("dashboard");
  const [activeToolId, setActiveToolId] = useState("dashboard-overview");
  const [moduleSearch, setModuleSearch] = useState("");
  const [data, setData] = useState<ApiData | null>(null);
  const [summary, setSummary] = useState<ApiData | null>(null);
  const [summaryAt, setSummaryAt] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [role, setRole] = useState("consumer");
  const [feedbackOutcome, setFeedbackOutcome] = useState("");
  const [feedbackSaving, setFeedbackSaving] = useState("");

  async function load(target: Section, targetModule = activeModuleId) {
    setActiveModuleId(targetModule);
    setSection(target);
    setLoading(true);
    setError("");
    setNotice("");
    try {
      let result: ApiData;
      if (target === "memberships") {
        result = {};
      } else if (target === "infrastructure") {
        const [database, storage] = await Promise.all([
          requestJson("/api/owner/admin/statistics"), requestJson("/api/owner/admin/storage"),
        ]);
        result = { ...database, ...storage };
      } else if (target === "security") {
        const [events, sessions] = await Promise.all([
          requestJson("/api/owner/admin/security"), requestJson("/api/owner/admin/sessions"),
        ]);
        result = { ...events, ...sessions };
      } else {
        result = await requestJson(`/api/owner/admin/${target === "subscribers" ? "test-subscribers" : target === "statistics" ? "statistics" : target}`);
      }
      setData(result);
      if (target === "statistics" || target === "infrastructure") {
        setSummary(result);
        setSummaryAt(new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" }));
      }
    } catch (reason) {
      setData(null);
      setError(reason instanceof Error ? reason.message : "تعذر الاتصال بالخادم.");
    } finally { setLoading(false); }
  }

  function selectTool(module: OwnerModule, item: OwnerTool) {
    if (item.navigationTarget) {
      const target = findToolTarget(item.navigationTarget);
      if (!target) {
        setError("تعذر العثور على الأداة الأساسية لهذا الرابط.");
        return;
      }
      setModuleSearch("");
      selectTool(target.module, target.tool);
      return;
    }
    setError("");
    setNotice("");
    setActiveModuleId(module.id);
    setActiveToolId(item.id);
    if (item.children?.length) {
      setSection(null);
      setData(null);
      setLoading(false);
    } else if (item.status === "available" && item.section) {
      void load(item.section, module.id);
    } else {
      setSection(null);
      setData(null);
      setLoading(false);
    }
  }

  function selectModule(item: OwnerModule) {
    selectTool(item, item.tools[0]);
  }

  useEffect(() => {
    let active = true;
    requestJson("/api/owner/admin/statistics")
      .then(result => { if (active) { setData(result); setSummary(result); setSummaryAt(new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })); } })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "تعذر الاتصال بالخادم."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function mutate(path: string, method: string, body?: Record<string, unknown>, success = "تم حفظ التغيير.") {
    setLoading(true);
    setError("");
    try {
      const result = await requestJson(path, method, body);
      setNotice(success);
      setData(result);
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر الاتصال بالخادم.");
      return false;
    } finally { setLoading(false); }
  }

  async function createFixture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await mutate("/api/owner/admin/test-subscribers", "POST", { role }, "أُنشئ سجل تجريبي معزول.")) {
      setRole("consumer");
      await load("subscribers");
    }
  }

  async function createCompany(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (await mutate("/api/owner/admin/catalog/companies", "POST", { name: String(form.get("name") ?? "") }, "حُفظت الشركة كمسودة خاصة.")) {
      await load("catalog");
    }
  }

  async function createCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (await mutate("/api/owner/admin/catalog/categories", "POST", { name: String(form.get("name") ?? "") }, "حُفظ التصنيف كمسودة خاصة.")) {
      await load("catalog");
    }
  }

  async function createProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const created = await mutate("/api/owner/admin/catalog/products", "POST", {
      name: String(form.get("name") ?? ""), description: String(form.get("description") ?? ""),
      unitLabel: String(form.get("unitLabel") ?? ""), companyId: String(form.get("companyId") ?? ""),
      categoryId: String(form.get("categoryId") ?? ""),
    }, "حُفظ المنتج كمسودة خاصة.");
    if (created) await load("catalog");
  }

  async function recordLearningFeedback(item: LearningRecommendation) {
    if (!feedbackOutcome || feedbackSaving) return;
    setFeedbackSaving(item.reference);
    setError("");
    try {
      await requestJson("/api/owner/admin/operations-learning/feedback", "POST", {
        feedbackId: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(), signalKey: item.signalKey,
        recommendationKey: item.recommendationKey, windowStart: item.windowStart,
        windowEnd: item.windowEnd, outcome: feedbackOutcome,
      });
      setNotice("تم حفظ نتيجة المراجعة الإدارية دون تغيير تلقائي للخدمات.");
      setFeedbackOutcome("");
      const refreshed = await requestJson("/api/owner/admin/statistics");
      setSummary(refreshed);
      if (section === "statistics") setData(refreshed);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر حفظ نتيجة المراجعة.");
    } finally { setFeedbackSaving(""); }
  }

  const catalog = data as unknown as Catalog | null;
  const subscribers = objectArray<TestSubscriber>(data, "subscribers");
  const rolesData = objectArray<{ role: string; membershipNumber: string; grants: Grant[] }>(data, "roles");
  const events = objectArray<Record<string, string | number>>(data, "events");
  const sessions = objectArray<Record<string, string | number | boolean | null>>(data, "sessions");
  const services = data?.services as Record<string, boolean> | undefined;
  const stats = data?.database as Record<string, number | string | null> | undefined;
  const summaryStats = summary?.database as Record<string, number | string | null> | undefined;
  const operationalLearning = summary?.operationalLearning as { observedAt?: number; source?: string; recommendationState?: string; recommendations?: LearningRecommendation[] } | undefined;
  const usage = data?.usage as { status: string; reason?: string; objects?: number; bytes?: number; pages?: number } | undefined;
  const visibleModules = testFixturesEnabled ? modules : modules.map(item => item.id === "subscribers" ? {
    ...item,
    tools: item.tools.map(child => child.id === "subscribers-test-fixtures" ? {
      ...child, status: "locked" as const, section: undefined,
      detail: "سجلات الاختبار الاصطناعية متاحة في بيئة DEMO المعزولة فقط.",
    } : child),
  } : item);
  const activeModule = visibleModules.find(item => item.id === activeModuleId) ?? visibleModules[0];
  const activeTool = activeModule.tools.find(item => item.id === activeToolId) ?? activeModule.tools[0];
  const normalizedSearch = moduleSearch.trim().toLocaleLowerCase();
  const filteredModules = visibleModules.filter(item => !normalizedSearch ||
    `${item.title} ${item.english}`.toLocaleLowerCase().includes(normalizedSearch) ||
    item.tools.some(child => toolMatches(child, normalizedSearch)));

  function renderToolButton(module: OwnerModule, child: OwnerTool, depth = 0): ReactNode {
    const labelMatches = !normalizedSearch || `${child.title} ${child.english}`.toLocaleLowerCase().includes(normalizedSearch);
    const expanded = Boolean(child.children?.length && (activeToolId === child.id || normalizedSearch));
    const visibleChildren = child.children?.filter(grandchild => !normalizedSearch || labelMatches || toolMatches(grandchild, normalizedSearch)) ?? [];
    const contents = <>
      <span className="owner-admin-tool-icon" aria-hidden="true">{child.icon}</span>
      <span className="owner-admin-tool-label"><strong>{child.title}</strong><small lang="en" dir="ltr">{child.english}</small></span>
      <span className={`owner-admin-module-status ${child.status}`}>{statusLabels[child.status]}</span>
    </>;
    return <div className="owner-admin-tool-group" key={child.id}>
      {child.navigationTarget ? <a id={`owner-tool-reference-${child.id}`} href={`#owner-tool-${child.navigationTarget}`}
        aria-label={`${child.title} — رابط إلى الأداة الأساسية`} aria-current={activeToolId === child.id ? "page" : undefined}
        className={`owner-admin-tool-button owner-admin-tool-reference ${child.status}`}
        onClick={event => { event.preventDefault(); selectTool(module, child); }}>
        {contents}
      </a> : <button id={`owner-tool-${child.id}`} type="button" aria-current={activeToolId === child.id ? "page" : undefined}
        aria-expanded={child.children?.length ? expanded : undefined} aria-controls={child.children?.length ? `owner-tools-${child.id}` : undefined}
        className={`owner-admin-tool-button ${activeToolId === child.id ? "selected" : ""} ${child.status}`}
        disabled={loading || (child.status !== "available" && !child.children?.length)}
        onClick={() => selectTool(module, child)}>{contents}</button>}
      {expanded && <div id={`owner-tools-${child.id}`} className={`owner-admin-tool-list nested depth-${depth + 1}`} aria-label={`أدوات ${child.title}`}>
        {visibleChildren.map(grandchild => renderToolButton(module, grandchild, depth + 1))}
      </div>}
    </div>;
  }

  return <section className="owner-admin" aria-labelledby="owner-admin-title">
    <div className="owner-admin-heading">
      <div><p className="owner-admin-eyebrow">مركز القيادة الرقمي · SAFAQAT</p><h2 id="owner-admin-title">مركز إدارة المنصة</h2>
        <p>رؤية إدارية آمنة للخدمات والبنية التقنية. لا تُعرض بيانات المشتركين الحقيقية ولا تُفتح الخدمات المقيدة.</p></div>
      <button type="button" className="owner-admin-secondary" disabled={loading || !section || section === "memberships"} onClick={() => { if (section) void load(section); }}>تحديث القسم</button>
    </div>
    <section className="owner-admin-command-summary" aria-label="ملخص النظام الموثق">
      <div className="owner-admin-orb" aria-hidden="true"><span>ص</span><i /><b /></div>
      <div className="owner-admin-summary-copy"><span className="owner-admin-eyebrow">حالة المنصة</span><strong>{summaryStats?.status === "healthy" ? "الأنظمة الأساسية سليمة" : summaryStats?.status === "degraded" ? "تحتاج الأنظمة إلى مراجعة" : "جارٍ التحقق من الحالة"}</strong>
        <small>بيانات تقنية من واجهة إدارة المالك · آخر قراءة {summaryAt || "—"}</small></div>
      <div className="owner-admin-summary-metrics">
        <div><span>جداول قاعدة البيانات</span><strong>{summaryStats?.tableCount ?? "—"}</strong></div>
        <div><span>سلامة العلاقات</span><strong>{summaryStats?.foreignKeyViolations === 0 ? "سليمة" : summaryStats?.foreignKeyViolations ?? "—"}</strong></div>
        <div><span>الترحيلات المطبقة</span><strong>{summaryStats?.appliedMigrationCount ?? "—"}</strong></div>
      </div>
    </section>
    <section className="owner-admin-learning" aria-label="رصد الأنماط التشغيلية">
      <div><strong>رصد الأنماط التشغيلية</strong><small>ملخصات تقنية موثقة فقط · لا تُقرأ سجلات المشتركين ولا تُنفذ إجراءات تلقائية.</small></div>
      {operationalLearning?.recommendations?.length ? <div className="owner-admin-learning-list">
        {operationalLearning.recommendations.map(item => <article key={item.reference}>
          <strong>{item.recommendationKey === "review_smtp_delivery" ? "مراجعة نمط تسليم البريد" : item.recommendationKey === "review_database_integrity" ? "مراجعة سلامة قاعدة البيانات" : "مراجعة زمن استجابة قاعدة البيانات"}</strong>
          <small>دليل مرصود: {item.evidenceCount} · نتائج مراجعة سابقة: {item.feedback.total} · الحالة: {item.learningState === "insufficient_feedback" ? "تحتاج مزيدًا من النتائج" : item.learningState === "review_before_repeat" ? "تستلزم مراجعة بشرية" : "مستندة إلى نتائج سابقة"}</small>
          <div className="owner-admin-learning-actions"><select aria-label="نتيجة المراجعة" value={feedbackOutcome} onChange={event => setFeedbackOutcome(event.target.value)}>
            <option value="">اختر نتيجة المراجعة</option><option value="improved">تحسن</option><option value="no_change">لا تغيير</option><option value="regressed">تراجع</option><option value="not_applied">لم تُطبق</option>
          </select><button type="button" disabled={!feedbackOutcome || Boolean(feedbackSaving)} onClick={() => void recordLearningFeedback(item)}>{feedbackSaving === item.reference ? "جارٍ الحفظ…" : "حفظ النتيجة"}</button></div>
        </article>)}
      </div> : <small>{operationalLearning?.recommendationState === "no_recurring_pattern" ? "لم يظهر نمط متكرر في الفترة المرصودة." : "لا توجد بيانات تاريخية كافية لإصدار توصية."}</small>}
    </section>
    <div className="owner-admin-module-layout">
      <aside className="owner-admin-navigation">
        <label className="owner-admin-search">البحث في الوحدات
          <input type="search" value={moduleSearch} onChange={event => setModuleSearch(event.target.value)} placeholder="ابحث بالعربية أو الإنجليزية" />
        </label>
        <nav className="owner-admin-module-list" aria-label="وحدات إدارة المالك">
          {filteredModules.map(item => {
            return <div className="owner-admin-navigation-group" key={item.id}>
              <button id={`owner-module-${item.id}`} type="button" aria-current={activeModuleId === item.id ? "page" : undefined}
                aria-pressed={activeModuleId === item.id}
                className={`owner-admin-module-button ${activeModuleId === item.id ? "selected" : ""}`} disabled={loading}
                onClick={() => selectModule(item)}>
                <span className="owner-admin-module-number" aria-hidden="true">{item.icon}</span>
                <span className="owner-admin-module-name"><strong>{item.title}</strong><small lang="en" dir="ltr">{item.english}</small></span>
                <span className={`owner-admin-module-status ${item.status}`}>{statusLabels[item.status]}</span>
              </button>
            </div>;
          })}
          {filteredModules.length === 0 && <p className="owner-admin-muted owner-admin-no-results">لا توجد وحدات مطابقة للبحث.</p>}
        </nav>
      </aside>
      <div className="owner-admin-main-panel">
        <div className="owner-admin-selected-tools" aria-label={`أدوات ${activeModule.title}`}>
          <div className="owner-admin-tools-heading"><span>أدوات الوحدة المختارة</span><small>{activeModule.tools.length} أداة · تظهر حالتها التشغيلية الفعلية</small></div>
          <div className="owner-admin-tool-grid">
            {activeModule.tools.filter(child => !normalizedSearch || toolMatches(child, normalizedSearch)).map(child => renderToolButton(activeModule, child))}
            {activeModule.tools.every(child => normalizedSearch && !toolMatches(child, normalizedSearch)) && <p className="owner-admin-muted">لا توجد أدوات مطابقة ضمن هذه الوحدة.</p>}
          </div>
        </div>
        {error && <p className="owner-admin-alert" role="alert">{error}</p>}
        {notice && <p className="owner-admin-notice" role="status">{notice}</p>}
        <div className="owner-admin-active-title"><div><p className="owner-admin-eyebrow">الوحدة {String(visibleModules.indexOf(activeModule) + 1).padStart(2, "0")} من ٢٤</p><h3><span aria-hidden="true">{activeModule.icon}</span> {activeModule.title}</h3><p className="owner-admin-active-tool">الأداة المختارة: {activeTool.title}</p></div>
          <span className={`owner-admin-module-status ${activeTool.status}`}>{statusLabels[activeTool.status]}</span></div>
        {activeTool.status !== "available" ? <section className={`owner-admin-module-message ${activeTool.status}`} aria-live="polite">
          <strong>{activeTool.status === "locked" ? "هذه الأداة مقفلة" : "هذه الأداة قيد التطوير"}</strong>
          <p>{activeTool.detail ?? activeModule.detail ?? "لم تُفعّل الوظائف التشغيلية لهذه الأداة بعد."}</p>
          <span>المعاينة البنيوية متاحة؛ الوظيفة التشغيلية غير مفعلة.</span>
        </section> : section === "memberships" ? <section className="owner-admin-membership-card" aria-label="عضوية المالك">
          <p className="owner-admin-eyebrow">سجل المالك الموثق</p><h4>رقم العضوية</h4><strong dir="ltr">{membershipNumber}</strong>
          <span className={`owner-admin-module-status ${ownerMfaVerified ? "available" : "locked"}`}>{ownerMfaVerified ? "جلسة MFA موثقة" : "يتطلب التحقق"}</span>
          <p>لا تُعرض في هذا القسم بيانات عضويات المشتركين.</p>
        </section> : loading ? <p className="owner-admin-loading" role="status">جارٍ تحميل بيانات القسم…</p> : <div className="owner-admin-panel">
      {section === "subscribers" && <>
        <div className="owner-admin-panel-title"><h3>مشتركون تجريبيون فقط</h3><span className="owner-admin-chip">لا توجد بيانات حقيقية</span></div>
        <form className="owner-admin-form owner-admin-inline" onSubmit={createFixture}>
          <label>نوع سجل الاختبار<select value={role} onChange={event => setRole(event.target.value)}>{roles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <button className="owner-admin-primary" type="submit">إنشاء سجل اصطناعي</button>
        </form>
        <div className="owner-admin-list">{subscribers.map(item => <article className="owner-admin-row" key={item.id}>
          <div><strong>{item.displayName}</strong><small dir="ltr">{item.id}</small></div>
          <span>{roles.find(([value]) => value === item.role)?.[1] ?? item.role}</span>
          <span className={`owner-admin-state ${item.state}`}>{item.state === "active" ? "نشط تجريبي" : "موقوف تجريبي"}</span>
          <button type="button" className="owner-admin-secondary" disabled={loading} onClick={async () => {
            if (await mutate(`/api/owner/admin/test-subscribers/${item.id}`, "PATCH",
              { state: item.state === "active" ? "suspended" : "active" }, "حُدثت حالة السجل التجريبي.")) await load("subscribers");
          }}>{item.state === "active" ? "إيقاف الاختبار" : "إعادة تنشيط الاختبار"}</button>
        </article>)}</div>
      </>}

      {section === "permissions" && <>
        <div className="owner-admin-panel-title"><h3>دور المالك والصلاحيات الحالية</h3><span className="owner-admin-chip">عضوية 000000</span></div>
        <p className="owner-admin-muted">لا توجد حسابات إدارية أخرى في نموذج الهوية الحالي. هذه المنح لا تفتح واجهات الإدارة العامة المعطلة.</p>
        {rolesData.flatMap(item => item.grants.map(grant => <label className="owner-admin-permission" key={grant.permission}>
          <span><strong>{grant.label}</strong><small dir="ltr">{grant.permission}</small></span>
          <input type="checkbox" checked={grant.granted} disabled={loading} onChange={event => void mutate(
            "/api/owner/admin/permissions", "POST", { permission: grant.permission, granted: event.target.checked }, "حُدثت صلاحية المالك.")}/>
        </label>))}
      </>}

      {section === "statistics" && <>
        <div className="owner-admin-panel-title"><h3>إحصاءات تشغيلية حقيقية</h3><span className="owner-admin-chip">بدون عدّ سجلات المشتركين</span></div>
        <div className="owner-admin-metrics">
          <Metric label="صحة اتصال قاعدة البيانات" value={stats?.status === "healthy" ? "سليمة" : "تحتاج فحصًا"} />
          <Metric label="الجداول التقنية" value={stats?.tableCount ?? "غير متاح"} />
          <Metric label="مخالفات العلاقات" value={stats?.foreignKeyViolations ?? "غير متاح"} />
          <Metric label="الترحيلات المطبقة" value={stats?.appliedMigrationCount ?? "غير متاح"} />
          <Metric label="زمن الاستعلام" value={typeof stats?.queryLatencyMs === "number" ? `${stats.queryLatencyMs} ms` : "غير متاح"} />
        </div>
      </>}

      {section === "infrastructure" && <>
        <div className="owner-admin-panel-title"><h3>البنية التحتية المقاسة</h3><span className="owner-admin-chip">قيم فعلية فقط</span></div>
        <div className="owner-admin-metrics">
          <Metric label="حالة قاعدة البيانات" value={stats?.status === "healthy" ? "سليمة" : stats?.status === "degraded" ? "متدهورة" : "غير متاح"} />
          <Metric label="الجداول التقنية" value={stats?.tableCount ?? "غير متاح"} />
          <Metric label="مخالفات العلاقات" value={stats?.foreignKeyViolations ?? "غير متاح"} />
          <Metric label="الترحيلات المطبقة" value={stats?.appliedMigrationCount ?? "غير متاح"} />
          <Metric label="زمن الاستعلام" value={typeof stats?.queryLatencyMs === "number" ? `${stats.queryLatencyMs} ms` : "غير متاح"} />
        </div>
        <h4>التخزين الخاص</h4>
        {usage?.status === "verified" ? <div className="owner-admin-metrics"><Metric label="الأجسام المقاسة بالكامل" value={usage.objects ?? 0} />
          <Metric label="الحجم الإجمالي" value={formatBytes(usage.bytes ?? 0)} /><Metric label="صفحات القياس" value={usage.pages ?? 0} /></div>
          : <p className="owner-admin-alert">لا يوجد قياس كامل موثوق الآن. لا نعرض تقديرًا جزئيًا.</p>}
      </>}

      {section === "security" && <>
        <div className="owner-admin-panel-title"><h3>الجلسات النشطة والسجل الأمني</h3><button className="owner-admin-danger" type="button" disabled={loading}
          onClick={async () => { if (await mutate("/api/owner/admin/sessions/revoke-others", "POST", {}, "أُبطلت الجلسات الأخرى.")) await load("security"); }}>إبطال الجلسات الأخرى</button></div>
        <h4>الجلسات</h4><div className="owner-admin-list">{sessions.map((item, index) => <article className="owner-admin-row" key={`${item.fingerprint}-${index}`}>
          <div><strong dir="ltr">{String(item.fingerprint ?? "")}</strong><small>{item.current ? "الجلسة الحالية" : "جلسة المالك"}</small></div>
          <span>تنتهي: {new Date(Number(item.expiresAt) * 1000).toLocaleString("ar-EG")}</span>
          <span className={`owner-admin-state ${item.revokedAt ? "suspended" : "active"}`}>{item.revokedAt ? "مبطلة" : "صالحة"}</span>
        </article>)}</div>
        <h4>آخر أحداث التدقيق</h4><div className="owner-admin-list">{events.map(item => <article className="owner-admin-row" key={String(item.id)}>
          <strong>{String(item.action)}</strong><span>{String(item.result)}</span><time>{new Date(Number(item.occurredAt) * 1000).toLocaleString("ar-EG")}</time>
        </article>)}</div>
      </>}

      {section === "settings" && <>
        <div className="owner-admin-panel-title"><h3>إعدادات المنصة وحالة الخدمات</h3><span className="owner-admin-chip">قراءة فقط</span></div>
        <p className="owner-admin-ltr">Origin: {String(data?.appOrigin ?? "unavailable")}</p>
        <div className="owner-admin-metrics">
          <Metric label="قاعدة البيانات" value={data?.bindings && (data.bindings as Record<string, boolean>).database ? "مرتبطة" : "غير متاحة"} />
          <Metric label="التخزين الخاص" value={data?.bindings && (data.bindings as Record<string, boolean>).privateStorage ? "مرتبط" : "غير متاح"} />
          <Metric label="إعداد SMTP" value={data?.bindings && (data.bindings as Record<string, boolean>).smtpSecretConfigured ? "موجود (مخفي)" : "غير متاح"} />
          {Object.entries(services ?? {}).map(([key, enabled]) => <Metric key={key} label={serviceLabels[key] ?? key} value={enabled ? "مفعّل" : "متوقف"} />)}
        </div>
      </>}

      {section === "catalog" && <>
        <div className="owner-admin-panel-title"><h3>مسودات الكتالوج الخاصة</h3><span className="owner-admin-chip">غير منشورة • لا أسعار أو مخزون</span></div>
        <div className="owner-admin-forms">
          <form className="owner-admin-form" onSubmit={createCompany}><h4>إضافة شركة</h4><label>الاسم<input name="name" maxLength={120} required /></label><button className="owner-admin-primary">حفظ كمسودة</button></form>
          <form className="owner-admin-form" onSubmit={createCategory}><h4>إضافة تصنيف</h4><label>الاسم<input name="name" maxLength={120} required /></label><button className="owner-admin-primary">حفظ كمسودة</button></form>
          <form className="owner-admin-form" onSubmit={createProduct}><h4>إضافة منتج خاص</h4>
            <label>اسم المنتج<input name="name" maxLength={160} required /></label><label>وحدة البيع<input name="unitLabel" maxLength={40} required /></label>
            <label>الوصف<textarea name="description" maxLength={1200} /></label>
            <label>الشركة<select name="companyId" required defaultValue=""><option value="" disabled>اختر شركة</option>{(catalog?.companies ?? []).filter(item => item.state === "draft").map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label>التصنيف<select name="categoryId" required defaultValue=""><option value="" disabled>اختر تصنيفًا</option>{(catalog?.categories ?? []).filter(item => item.state === "draft").map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <button className="owner-admin-primary" disabled={!catalog?.companies.length || !catalog?.categories.length}>حفظ كمسودة خاصة</button>
          </form>
        </div>
        <h4>الشركات</h4><div className="owner-admin-list">{(catalog?.companies ?? []).map(item => <CatalogNameRow key={item.id} item={item} entity="companies" onSaved={() => void load("catalog")} onMutate={mutate} />)}</div>
        <h4>التصنيفات</h4><div className="owner-admin-list">{(catalog?.categories ?? []).map(item => <CatalogNameRow key={item.id} item={item} entity="categories" onSaved={() => void load("catalog")} onMutate={mutate} />)}</div>
        <h4>المنتجات</h4><div className="owner-admin-list">{(catalog?.products ?? []).map(item => <CatalogProductRow key={item.id} item={item} catalog={catalog} onSaved={() => void load("catalog")} onMutate={mutate} />)}</div>
      </>}

      {section === "storage" && <>
        <div className="owner-admin-panel-title"><h3>استخدام التخزين الخاص</h3><span className="owner-admin-chip">لا تُعرض أسماء الملفات أو مفاتيحها</span></div>
        {usage?.status === "verified" ? <div className="owner-admin-metrics"><Metric label="الأجسام المقاسة بالكامل" value={usage.objects ?? 0} />
          <Metric label="الحجم الإجمالي" value={formatBytes(usage.bytes ?? 0)} /><Metric label="صفحات القياس" value={usage.pages ?? 0} /></div>
          : <p className="owner-admin-alert">لا يوجد قياس كامل موثوق الآن. لا نعرض تقديرًا جزئيًا.</p>}
      </>}
        </div>}
      </div>
    </div>
    <nav className="owner-admin-bottom-nav" aria-label="تنقل المالك السريع">
      {[
        ["dashboard", "⌂", "الرئيسية"], ["catalog", "▤", "الكتالوج"], ["security", "⛨", "الأمان"],
        ["settings", "⚙", "الإعدادات"], ["memberships", "♛", "العضوية"],
      ].map(([id, icon, label]) => {
        const target = visibleModules.find(item => item.id === id);
        return target ? <button key={id} type="button" aria-current={activeModuleId === id ? "page" : undefined}
          onClick={() => selectModule(target)}><span aria-hidden="true">{icon}</span><small>{label}</small></button> : null;
      })}
    </nav>
  </section>;
}

function Metric({ label, value }: { label: string; value: string | number | null }) {
  return <article className="owner-admin-metric"><span>{label}</span><strong>{String(value ?? "غير متاح")}</strong></article>;
}

function CatalogNameRow({ item, entity, onSaved, onMutate }: {
  item: Company; entity: "companies" | "categories"; onSaved: () => void;
  onMutate: (path: string, method: string, body?: Record<string, unknown>, success?: string) => Promise<boolean>;
}) {
  const [name, setName] = useState(item.name);
  return <form className="owner-admin-row" onSubmit={async event => {
    event.preventDefault();
    if (await onMutate(`/api/owner/admin/catalog/${entity}/${item.id}`, "PATCH", { name }, "حُدثت المسودة.")) onSaved();
  }}>
    <input aria-label="اسم المسودة" value={name} maxLength={120} required onChange={event => setName(event.target.value)} />
    <span className={`owner-admin-state ${item.state === "draft" ? "active" : "suspended"}`}>{item.state === "draft" ? "مسودة خاصة" : "مؤرشفة"}</span>
    {item.state === "draft" && <><button className="owner-admin-secondary">حفظ</button><button type="button" className="owner-admin-danger" onClick={async () => {
      if (await onMutate(`/api/owner/admin/catalog/${entity}/${item.id}/archive`, "POST", {}, "أُرشفت المسودة.")) onSaved();
    }}>أرشفة</button></>}
  </form>;
}

function CatalogProductRow({ item, catalog, onSaved, onMutate }: {
  item: Product; catalog: Catalog | null; onSaved: () => void;
  onMutate: (path: string, method: string, body?: Record<string, unknown>, success?: string) => Promise<boolean>;
}) {
  const [name, setName] = useState(item.name);
  const [description, setDescription] = useState(item.description);
  const [unitLabel, setUnitLabel] = useState(item.unitLabel);
  const [companyId, setCompanyId] = useState(item.companyId);
  const [categoryId, setCategoryId] = useState(item.categoryId);
  return <form className="owner-admin-product-row" onSubmit={async event => {
    event.preventDefault();
    if (await onMutate(`/api/owner/admin/catalog/products/${item.id}`, "PATCH", { name, description, unitLabel, companyId, categoryId }, "حُدثت مسودة المنتج.")) onSaved();
  }}>
    <input aria-label="اسم المنتج" value={name} maxLength={160} required onChange={event => setName(event.target.value)} />
    <input aria-label="الوحدة" value={unitLabel} maxLength={40} required onChange={event => setUnitLabel(event.target.value)} />
    <input aria-label="الوصف" value={description} maxLength={1200} onChange={event => setDescription(event.target.value)} />
    <select aria-label="الشركة" value={companyId} onChange={event => setCompanyId(event.target.value)}>{(catalog?.companies ?? []).filter(row => row.state === "draft").map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select>
    <select aria-label="التصنيف" value={categoryId} onChange={event => setCategoryId(event.target.value)}>{(catalog?.categories ?? []).filter(row => row.state === "draft").map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select>
    <span className={`owner-admin-state ${item.state === "draft" ? "active" : "suspended"}`}>{item.state === "draft" ? "مسودة خاصة" : "مؤرشف"}</span>
    {item.state === "draft" && <><button className="owner-admin-secondary">حفظ</button><button type="button" className="owner-admin-danger" onClick={async () => {
      if (await onMutate(`/api/owner/admin/catalog/products/${item.id}/archive`, "POST", {}, "أُرشفت مسودة المنتج.")) onSaved();
    }}>أرشفة</button></>}
  </form>;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} bytes`;
  const units = ["KB", "MB", "GB", "TB"];
  let size = bytes / 1024;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) { size /= 1024; index += 1; }
  return `${size.toFixed(1)} ${units[index]}`;
}

const serviceLabels: Record<string, string> = {
  publicEnrollment: "التسجيل العام", directEmailRegistration: "التسجيل بالبريد", googleEnrollment: "تسجيل Google",
  accounts: "الحسابات", orders: "الطلبات", payments: "المدفوعات",
  delivery: "التوصيل", sms: "SMS", whatsapp: "واتساب", financial: "الخدمات المالية", googleAuth: "Google OAuth",
};
