export const sections = ["categories", "products", "product", "cart", "orders", "messages", "account", "roles", "coverage", "nearby"] as const;
export type Section = typeof sections[number];
export type Language = "ar" | "en";
type Label = readonly [string, string];

export const categories = [
  { id: "food", name: ["مواد غذائية", "Food"], icon: "box" },
  { id: "beverages", name: ["مشروبات", "Beverages"], icon: "drink" },
  { id: "cleaning", name: ["منظفات", "Cleaning"], icon: "spark" },
  { id: "dairy", name: ["ألبان", "Dairy"], icon: "drop" },
  { id: "snacks", name: ["سناكس", "Snacks"], icon: "bag" },
  { id: "oils", name: ["زيوت", "Oils"], icon: "drop" },
  { id: "frozen", name: ["مجمدات", "Frozen"], icon: "snow" },
  { id: "other", name: ["المزيد", "More"], icon: "layers" },
] as const satisfies ReadonlyArray<{ id: string; name: Label; icon: string }>;

export type Product = {
  id: string;
  category: typeof categories[number]["id"];
  name: Label;
  image: string;
  priceLabel: Label | null;
  supplierLabel: Label | null;
  availabilityLabel: Label | null;
  placeholder: boolean;
};

export const products: readonly Product[] = categories.map(category => ({
  id: "preview-" + category.id,
  category: category.id,
  name: ["صفقات", "SAFAQAT"],
  image: "/images/brand-original.png",
  priceLabel: null,
  supplierLabel: null,
  availabilityLabel: null,
  placeholder: true,
}));

export const labels = {
  dashboard: ["الرئيسية", "Dashboard"], categories: ["الأقسام", "Categories"],
  products: ["منتجات الجملة", "Wholesale products"], product: ["تفاصيل المنتج", "Product details"],
  cart: ["السلة", "Cart"], orders: ["طلباتي", "Orders"], messages: ["الرسائل", "Messages"],
  account: ["حسابي", "Account"], roles: ["قوائم صفقات", "SAFAQAT roles"],
  coverage: ["النطاق الجغرافي", "Coverage"], nearby: ["الطلبات والعروض القريبة", "Nearby requests and offers"],
} as const;

export const copy = {
  back: ["العودة إلى صفقات", "Back to SAFAQAT"], menu: ["القائمة", "Menu"],
  guest: ["تصفح كزائر", "Browse as a guest"],
  guestBrowse: ["يمكنك الآن تصفح التطبيق ومشاهدة المنتجات والأسعار بكل حرية.", "Browse the app and view products and prices freely."],
  guestJoin: ["للشراء أو طلب عروض الجملة، قم بإنشاء حساب أو تسجيل الدخول لاحقًا.", "To buy or request wholesale offers, create an account or sign in later."],
  browse: ["تصفح المنتجات", "Browse products"], search: ["ابحث عن قسم أو منتج", "Search categories or products"],
  sort: ["الترتيب", "Sort"],
  defaultSort: ["الترتيب الافتراضي", "Default order"],
  categorySort: ["الأقسام أبجدياً", "Category A–Z"],
  governorateFilter: ["تصفية حسب المحافظة", "Filter by governorate"],
  all: ["الكل", "All"], sample: ["منتج تجريبي", "Sample product"],
  noPrice: ["السعر غير منشور", "Price unpublished"], unavailable: ["غير منشور", "Unpublished"],
  supplier: ["المورد", "Supplier"], stock: ["التوفر", "Availability"], wholesale: ["سعر الجملة", "Wholesale price"],
  noCatalog: ["المعروض نماذج للعرض فقط. لم يُنشر كتالوج البيع بعد.", "These are samples. The live catalog hasn’t been published yet."],
  add: ["أضف للسلة", "Add to cart"], added: ["أضيف إلى سلة المعاينة", "Added to preview cart"],
  previewCart: ["سلة معاينة محفوظة في هذا المتصفح", "Preview cart saved in this browser"],
  emptyCart: ["سلة المعاينة فارغة", "Your preview cart is empty"],
  remove: ["إزالة", "Remove"], increase: ["زيادة الكمية", "Increase quantity"], decrease: ["تقليل الكمية", "Decrease quantity"],
  summary: ["ملخص السلة", "Cart summary"], units: ["الوحدات في المعاينة", "Preview units"],
  checkout: ["متابعة الشراء", "Continue to checkout"], signIn: ["تسجيل الدخول أو إنشاء حساب بالبريد", "Sign in or create an account with email"],
  private: ["يتطلب هذا القسم تسجيل الدخول.", "Sign in to open this area."],
  accountOnly: ["حسابك مفعل، لكن لا يوجد ملف عضوية سوق مرتبط به بعد. تظل أدوات السوق الخاصة مقيدة حتى استكمال ملف العضوية.", "Your account is active, but it is not linked to a marketplace membership yet. Private marketplace tools stay restricted until a membership profile is completed."],
  enrollmentDisabled: ["التسجيل في السوق غير متاح حالياً. يمكنك متابعة تصفح المنتجات.", "Marketplace enrollment is currently unavailable. You can continue browsing products."],
  chooseRole: ["اختر نوع الحساب من الصفحة الرئيسية لمتابعة التسجيل.", "Choose an account role on the home page to continue enrollment."],
  chooseRoleButton: ["اختيار نوع الحساب", "Choose an account role"],
  nativeSignedIn: ["تم تسجيل الدخول بالبريد الإلكتروني:", "Signed in with email:"],
  signOut: ["تسجيل الخروج", "Sign out"],
  authUnavailable: ["تعذر التحقق من حالة الحساب. حاول تحديث الصفحة.", "Account status is temporarily unavailable. Refresh and try again."],
  tryAgain: ["إعادة المحاولة", "Try again"],
  session: ["جارٍ التحقق من الجلسة…", "Checking your session…"],
  empty: ["لا توجد بيانات متاحة في هذا القسم حالياً.", "There is no data available here yet."],
  none: ["لا توجد نتائج مطابقة.", "No matching results."],
  coverageSample: ["خريطة توضيحية", "Illustrative map"], governorate: ["المحافظة", "Governorate"],
  noLocation: ["لم يُحدد موقع", "No location set"], radius: ["أقصى نطاق", "Maximum radius"],
  distance: ["50 كم", "50 km"], priority: ["الأولوية", "Priority"],
  localFirst: ["داخل المحافظة أولاً، ثم الأقرب داخل نطاق الخدمة.", "Same governorate first, then nearest within the service radius."],
  requests: ["طلبات", "Requests"], offers: ["عروض", "Offers"],
  noNearby: ["لا توجد طلبات أو عروض منشورة للعرض حالياً.", "There are no published requests or offers to show yet."],
  roleNote: ["القوائم حسب الدور. يتطلب استخدام الأدوات الخاصة حساباً مصرحاً له.", "Explore role navigation. Private tools require an authorized account."],
} as const;

export const roles = [
  { name: ["التاجر", "Retailer"], icon: "store", description: ["تصفح عروض الجملة ومتطلبات متجرك", "Browse wholesale offers for your shop"], section: "products" },
  { name: ["المورد", "Supplier"], icon: "box", description: ["استكشف نطاق العرض والطلبات", "Explore service coverage and requests"], section: "coverage" },
  { name: ["المشتري", "Buyer"], icon: "cart", description: ["استكشف الأقسام ومنتجات الجملة", "Explore categories and wholesale products"], section: "categories" },
  { name: ["مندوب التوصيل", "Courier"], icon: "pin", description: ["اطلع على نطاق خدمة التوصيل", "View delivery service coverage"], section: "coverage" },
  { name: ["مندوب مبيعات شركات", "Sales representative"], icon: "team", description: ["استكشف الطلبات والعروض المحلية", "Explore local requests and offers"], section: "nearby" },
] as const;
