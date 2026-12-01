"use client";
import businessActivities from "../../../shared/businessActivities.json";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Language } from "./landingMessages";
import { registrationMessages } from "./registrationMessages";
import BirthDateFields from "./BirthDateFields";
import RegistrationLocation from "./RegistrationLocation";
import RegistrationCamera from "./RegistrationCamera";
import VerificationDossier from "./VerificationDossier";
import RegistrationPlateArtwork from "./RegistrationPlateArtwork";
import SelectionList from "./SelectionList";
import OptionalImagePicker from "./OptionalImagePicker";
import { GmailVerification } from "./ContactVerification";
import ContextHelp from "./ContextHelp";
import EmailPhoneAuthorization from "./EmailPhoneAuthorization";
import "./RegistrationPreview.css";
import { ScrollToTop } from "./ScrollProgressRegion";
import type { Draft, SubmissionReceipt } from "./RegistrationDraft";
import MembershipCard from "./MembershipCard";

export type RegistrationRole = keyof typeof registrationMessages.ar.title;

const vehicleTypes = (language: Language) => {
  const copy = registrationMessages[language];
  return [
    { value: "truck", label: copy.truck }, { value: "car", label: copy.car },
    { value: "rider", label: copy.rider }, { value: "bicycle", label: copy.bicycle },
  ];
};

export default function RegistrationPreview({ role, language, initialVehicleType = "", googleEnabled = false, verifiedEmail = "", canRestartEnrollment = false, draft, preview = false, embeddedAndroid = false }: {
  role: RegistrationRole; language: Language; initialVehicleType?: string; googleEnabled?: boolean; verifiedEmail?: string;
  canRestartEnrollment?: boolean; draft?: Draft; preview?: boolean; embeddedAndroid?: boolean;
}) {
  const copy = registrationMessages[language];
  const ar = language === "ar";
  const fields = draft?.fields;
  const [name, setName] = useState(fields?.fullName ?? "");
  const [businessName, setBusinessName] = useState(fields?.businessName ?? "");
  const business = role === "merchant" || role === "supplier";
  const courier = role === "courier";
  const consumer = role === "consumer";
  const identity = courier || role === "supplier";
  const [authorization, setAuthorization] = useState<{ email: string | undefined; phone: string } | null>(null);
  const googlePending = googleEnabled && (!verifiedEmail || authorization?.email !== verifiedEmail);
  const [vehicleType, setVehicleType] = useState(fields?.vehicleType ?? initialVehicleType);
  const [businessType, setBusinessType] = useState(fields?.activityCode ?? "");
  const businessTypes = role === "supplier"
    ? businessActivities.supplier
    : businessActivities.retailer;
  const cameraItems = [
    { key: "idFront", label: copy.idFront }, { key: "idBack", label: copy.idBack },
    { key: "faceVideo", label: copy.selfie, selfie: true, videoOnly: true },
  ];
  const vehicleItems = vehicleType && vehicleType !== "bicycle" ? [
    { key: "vehicleLicenseFront", label: copy.vehicleLicenseFront },
    { key: "vehicleLicenseBack", label: copy.vehicleLicenseBack },
    { key: "drivingLicenseFront", label: copy.drivingLicenseFront },
    { key: "drivingLicenseBack", label: copy.drivingLicenseBack },
    { key: "vehiclePhoto", label: copy.vehiclePhoto },
  ] : [];

  const policies = [copy.terms, copy.privacy, copy.commission, copy.sales, copy.deliveryPolicy];
  const unsupported = role === "sales_representative" || role === "factory";
  const [confirmed, setConfirmed] = useState(() => new Set(draft?.confirmations ?? []));
  const [saving, setSaving] = useState<string>();
  const [sectionStatus, setSectionStatus] = useState<Record<string, string>>({});
  const [requestedStep, setRequestedStep] = useState<number>();
  const [accepted, setAccepted] = useState(false);
  const [completionMessage, setCompletionMessage] = useState("");
  const [receipt, setReceipt] = useState(draft?.completion?.submission);
  const canSubmit = Boolean(draft?.completion?.policyVersions) && (consumer || role === "merchant");
  const requiredConfirmed = confirmed.has("basics") && confirmed.has("location") &&
    (consumer || confirmed.has("business"));
  const previousAuthorizedPhone = useRef<string>(null);
  const onPhoneAuthorized = useCallback((phone: string | null) => {
    if (phone) {
      if (previousAuthorizedPhone.current && phone !== previousAuthorizedPhone.current) {
        setConfirmed(new Set());
        setAccepted(false);
      }
      previousAuthorizedPhone.current = phone;
    }
    setAuthorization(phone ? { email: verifiedEmail, phone } : null);
  }, [verifiedEmail]);
  const hasBasics = consumer || role === "merchant";
  const emailReady = googleEnabled && Boolean(verifiedEmail);
  const phoneReady = googleEnabled && !googlePending;
  const addressStep = courier ? (vehicleType !== "bicycle" ? 6 : 5) : business ? 5 : 4;
  const finalStep = addressStep + (business ? 2 : 1);
  const completedSteps = new Set<number>();
  if (emailReady) completedSteps.add(1);
  if (phoneReady) {
    completedSteps.add(2);
    if (hasBasics && confirmed.has("basics")) completedSteps.add(3);
    if ((business && confirmed.has("business")) || (courier && confirmed.has("vehicle"))) completedSteps.add(4);
    if (confirmed.has("location")) completedSteps.add(addressStep);
    if (business && confirmed.has("optional")) completedSteps.add(addressStep + 1);
  }
  if (receipt) completedSteps.add(finalStep);
  const firstIncomplete = Array.from({ length: finalStep }, (_, i) => i + 1)
    .find(index => !completedSteps.has(index)) ?? finalStep;
  const lastAccessible = preview ? finalStep : !emailReady ? 1 : !phoneReady ? 2 : unsupported ? 2 : finalStep;
  const restoredStep = receipt ? finalStep : draft && draft.step >= 3 ? draft.step : firstIncomplete;
  const activeStep = Math.min(requestedStep ?? (preview ? 1 : restoredStep), lastAccessible);
  const viewport = useRef<HTMLDivElement>(null);
  const scrollContent = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(activeStep);
  useEffect(() => {
    if (previousStep.current === activeStep) return;
    previousStep.current = activeStep;
    viewport.current?.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, [activeStep]);
  const verifiedSteps = completedSteps.size;

  function invalidate(section: string) {
    setConfirmed(previous => {
      if (!previous.has(section)) return previous;
      const next = new Set(previous);
      next.delete(section);
      return next;
    });
    setAccepted(false);
  }

  function confirmSection(event: React.MouseEvent<HTMLButtonElement>, section: string, nextStep: number) {
    if (!draft || !phoneReady || saving) return;
    const form = event.currentTarget.form;
    if (!form) return;
    const fieldset = event.currentTarget.closest("fieldset");
    for (const input of fieldset?.querySelectorAll("input") ?? []) {
      if (input.type !== "file" && !input.reportValidity()) return;
    }

    setSaving(section);
    setSectionStatus(previous => ({ ...previous, [section]: "" }));
    const handled = form.dispatchEvent(new CustomEvent("safaqat-confirm-section", {
      cancelable: true,
      detail: {
        section, nextStep,
        done: (ok: boolean) => {
          setSaving(undefined);
          if (ok) {
            setConfirmed(previous => new Set([...previous, section]));
            setRequestedStep(nextStep);
          } else {
            setSectionStatus(previous => ({ ...previous, [section]: ar
              ? "تعذر تأكيد القسم. تحقق من البيانات والاتصال ثم أعد المحاولة."
              : "Could not confirm this section. Check the information and your connection, then retry." }));
          }
        },
      },
    }));
    if (handled) setSaving(undefined);
  }

  function submitRegistration(event: React.MouseEvent<HTMLButtonElement>) {
    if (!canSubmit || !phoneReady || !accepted || !requiredConfirmed || receipt || saving) return;
    const form = event.currentTarget.form;
    if (!form) return;
    setSaving("submission");
    setCompletionMessage("");
    const unhandled = form.dispatchEvent(new CustomEvent("safaqat-submit-registration", {
      cancelable: true,
      detail: {
        done: (submission?: SubmissionReceipt, error?: string) => {
          setSaving(undefined);
          if (submission) {
            setReceipt(submission);
            setAccepted(false);
            return;
          }
          if (error === "policy_versions_changed" || error === "draft_conflict") {
            setAccepted(false);
            setCompletionMessage(ar ? "تغيرت البيانات أو السياسات. أعد تحميل الصفحة وراجعها."
              : "The draft or policies changed. Reload and review them before submitting.");
          } else if (error === "submission_conflict" || error === "existing_account") {
            setCompletionMessage(ar ? "تعذر إرسال التسجيل. تواصل مع الدعم للتحقق من الحساب."
              : "Registration could not be submitted. Contact support to check the account.");
          } else {
            setCompletionMessage(ar ? "تعذر إرسال التسجيل. تحقق من المتطلبات ثم أعد المحاولة."
              : "Registration could not be submitted. Check the requirements and try again.");
          }
        },
      },
    }));
    if (unhandled) setSaving(undefined);
  }

  function sectionButton(section: string, nextStep: number, label = ar ? "تأكيد البيانات" : "Confirm information") {
    return <>
      <button type="button" className="registration-confirm-basics"
        disabled={!draft || !phoneReady || Boolean(saving) || confirmed.has(section)}
        onClick={event => confirmSection(event, section, nextStep)}>
        {saving === section ? (ar ? "جارٍ الحفظ…" : "Saving…") : label}
      </button>
      {sectionStatus[section] && <p role="status">{sectionStatus[section]}</p>}
    </>;
  }

  const unavailableButton = (reason: string) => <>
    <button type="button" className="registration-confirm-basics" disabled>{ar ? "تأكيد القسم" : "Confirm section"}</button>
    <p role="note">{reason}</p>
  </>;

  const emailLabel = ar ? "توثيق البريد الإلكتروني" : "Email verification";
  const phoneLabel = ar ? "تفويض رقم الهاتف عبر البريد الإلكتروني" : "Email authorization for mobile number";
  const step = (index: number, title: string, content: React.ReactNode) => ({ index, title, content });
  const stages = [
    step(1, emailLabel, <fieldset className="registration-section registration-gmail-section">
      <legend>{ar ? "توثيق البريد الإلكتروني عبر Google (مطلوب)" : "Google email verification (required)"}</legend>
      <GmailVerification language={language} googleEnabled={googleEnabled} verifiedEmail={verifiedEmail}
        canRestartEnrollment={canRestartEnrollment} />
      {embeddedAndroid && <p role="note">{ar ? "افتح الصفحة في متصفح هاتفك لمتابعة توثيق Google." : "Open this page in your phone browser to continue Google verification."}</p>}
    </fieldset>),
    step(2, phoneLabel, <fieldset className="registration-section registration-phone-section">
      <legend>{phoneLabel}</legend>
      <EmailPhoneAuthorization key={verifiedEmail} language={language} verified={emailReady} active={activeStep === 2}
        onAuthorized={onPhoneAuthorized} initialPhone={fields?.draftPhone} />
      {unsupported && <p role="note">{ar ? "متطلبات التسجيل والتفعيل لهذا الدور بانتظار الاعتماد."
        : "Registration and activation requirements for this role are awaiting approval."}</p>}
    </fieldset>),

    step(3, consumer || role === "merchant" ? copy.basics : copy.personalVerification, consumer || role === "merchant" ? <>
      <fieldset className="registration-section registration-basic-section"
        disabled={Boolean(saving)}>
        <legend>{copy.basics}</legend>
        <label>{copy.name}<input name="fullName" required maxLength={150} value={name} onChange={event => { setName(event.target.value); invalidate("basics"); }} /></label>
        <BirthDateFields language={language}
          initialDate={fields?.consumerBirthDate}
          onDateChange={() => invalidate("basics")} />
        {consumer && <OptionalImagePicker language={language} label={copy.addImage} name="consumerProfileImage" />}
        {sectionButton("basics", 4)}
      </fieldset>
    </> : identity ? <fieldset className="registration-section registration-identity-section">
      <legend>{copy.personalVerification}</legend>
      <RegistrationCamera language={language} items={cameraItems} />
      <VerificationDossier role={role} language={language} vehicleType="" section="identity"
        afterBirth={courier ? <OptionalImagePicker language={language} label={copy.addImage} name="courierProfileImage" /> : undefined} />
      {unavailableButton(copy.documentCaptureHelp)}
    </fieldset> : <p>{copy.preview}</p>),

    business ? step(4, copy.business, <fieldset className="registration-section registration-business-section" disabled={Boolean(saving)}>
      <legend>{copy.business}</legend>
      <label>{copy.businessName}<input name="businessName" required maxLength={150} value={businessName} onChange={event => { setBusinessName(event.target.value); invalidate("business"); }} /></label>
      <SelectionList label={copy.businessType} value={businessType} options={businessTypes.map(item => ({ value: item.id, label: item[language] }))}
        onChange={value => { setBusinessType(value); invalidate("business"); }} language={language} placeholder={copy.select} required />
      <input type="hidden" name="activityCode" value={businessType} />
      <label>{copy.premises}<input name="premisesAddress" defaultValue={fields?.premisesAddress} onChange={() => invalidate("business")} required maxLength={300} /></label>
      <label className="registration-disabled-field">{copy.commercialRegister}<input disabled value={copy.notActive} readOnly /></label>
      <label className="registration-disabled-field">{copy.taxCard}<input disabled value={language === "ar" ? "غير منشطة" : copy.notActive} readOnly /></label>
      {sectionButton("business", addressStep)}
    </fieldset>) : null,

    courier ? step(4, copy.delivery, <fieldset className="registration-section registration-vehicle-section" disabled={Boolean(saving)} onInput={() => invalidate("vehicle")}>
      <legend>{copy.delivery}</legend>
      <SelectionList id="courier-vehicle" label={copy.vehicle} value={vehicleType} options={vehicleTypes(language)}
        onChange={value => { setVehicleType(value); invalidate("vehicle"); }} language={language} placeholder={copy.select} required />
      <input type="hidden" name="vehicleType" value={vehicleType} />
      {vehicleType && vehicleType !== "bicycle" && <>
        {vehicleType === "car" || vehicleType === "truck" ? <p className="registration-ownership-review" role="status">{copy.manualOwnershipReview}</p> : null}
        <RegistrationPlateArtwork key={vehicleType} editable kind={vehicleType === "rider" ? "compact" : "wide"}
          image={`/images/vehicle-plates/${vehicleType === "rider" ? "motorcycle-light-blue" : vehicleType === "car" ? "car-blue" : "transport-red"}.png`}
          letters={fields?.vehicleType === vehicleType ? fields?.plateLetters : undefined}
          digits={fields?.vehicleType === vehicleType ? fields?.plateDigits : undefined}
          alt={copy.plate} lettersLabel={copy.plateLetters} digitsLabel={copy.plateDigits} />
        <ContextHelp label={copy.help} text={copy.plateHelp} />
      </>}
      {sectionButton("vehicle", 5, ar ? "تأكيد بيانات المركبة" : "Confirm vehicle information")}
    </fieldset>) : null,

    courier && vehicleType !== "bicycle" ? step(5, copy.vehicleVerification,
      <fieldset className="registration-section">
        <legend>{copy.vehicleVerification}</legend>
        {vehicleType && <RegistrationCamera key={`vehicle-captures-${vehicleType}`} language={language} items={vehicleItems} />}
        <VerificationDossier
          key={`vehicle-dossier-${vehicleType}`}
          role={role}
          language={language}
          vehicleType={vehicleType}
          section="vehicle"
        />
        {unavailableButton(copy.documentCaptureHelp)}
      </fieldset>) : null,

    step(addressStep, copy.location, <>
    <RegistrationLocation language={language} initial={fields} disabled={Boolean(saving)} active={activeStep === addressStep}
      onEdit={() => invalidate("location")}
      confirmation={sectionButton("location", business ? addressStep + 1 : finalStep,
        ar ? "حفظ وتأكيد الموقع" : "Save and Confirm Location")} />
    {!consumer && <div className="registration-coverage"><strong>{copy.coverage}</strong><p>{copy.coverageHint}</p>{unavailableButton(ar ? "إعداد نطاق الخدمة غير متاح حاليًا." : "Service coverage setup is currently unavailable.")}</div>}
    </>),
    business ? step(addressStep + 1, ar ? "المرفقات الاختيارية" : "Optional attachments",
      <fieldset className="registration-section">
      <div className="registration-premises-images">
        <OptionalImagePicker language={language}
          label={copy.premisesExterior} name="premisesExterior" />
        <OptionalImagePicker language={language}
          label={copy.premisesInterior} name="premisesInterior" />
      </div>
      <OptionalImagePicker language={language} label={copy.businessLogo} name="businessLogo"
        defaultImage="/images/safaqat-default-business-logo.jpg" />
      {sectionButton("optional", finalStep, ar ? "المتابعة بدون رفع مرفقات" : "Continue without uploading attachments")}
      </fieldset>) : null,
    step(finalStep, ar ? "قبول السياسات" : "Policy Acceptance", <>
      <fieldset className="registration-section registration-policies-section">
        <legend>{ar ? "قبول السياسات" : "Policy Acceptance"}</legend>
        <ul>{policies.map(policy => <li key={policy}>{policy}</li>)}</ul>
        <p>{copy.policyHint}</p>
        {receipt ? <p role="status">
          {receipt.state === "active"
            ? (ar ? "تم تفعيل عضويتك بنجاح." : "Your membership is active.")
            : (ar ? "تم إرسال التسجيل وهو قيد المراجعة." : "Registration submitted and pending review.")}{" "}
          {receipt.membershipNumber && <><span>{ar ? "رقم العضوية:" : "Membership number:"} </span><bdi>{receipt.membershipNumber}</bdi></>}
        </p> : <>
          <p role="note">{!canSubmit
            ? (ar ? "إرسال التسجيل غير متاح حتى اعتماد السياسات ومتطلبات التحقق."
              : "Submission is unavailable until policies and verification requirements are approved.")
            : !requiredConfirmed
              ? (ar ? "أكد الأقسام المطلوبة قبل إرسال التسجيل." : "Confirm the required sections before submitting.")
              : (ar ? "راجع السياسات وحدد الموافقة لإرسال التسجيل للمراجعة." : "Review and accept the policies to submit for review.")}</p>
          <label><input type="checkbox" checked={accepted} disabled={Boolean(saving)}
            onChange={event => setAccepted(event.target.checked)} />
            {ar ? "أوافق على جميع الشروط والأحكام والسياسات المذكورة أعلاه"
              : "I agree to all the terms and policies listed above."}</label>
          <button type="button" className="registration-confirm-basics" aria-describedby="registration-completion-status"
            disabled={!canSubmit || !phoneReady || !accepted || !requiredConfirmed || Boolean(saving)}
            aria-busy={saving === "submission"} onClick={submitRegistration}>
            {saving === "submission"
              ? (ar ? "جارٍ إرسال التسجيل…" : "Submitting registration…")
              : (ar ? "تأكيد الموافقة وإنهاء التسجيل" : "Confirm Agreement and Complete Registration")}
          </button>
        </>}
        <p id="registration-completion-status" role="status">{completionMessage}</p>
      </fieldset>
    </>),
  ].filter(stage => stage !== null);
  const currentStage = stages.find(stage => stage.index === activeStep);
  const label = ar ? "خطوات استكمال التسجيل" : "Registration steps";

  return <form className="safaqat-registration registration-journey" method="dialog" autoComplete="off"
    dir={ar ? "rtl" : "ltr"} data-registration-stage={activeStep} onSubmit={event => event.preventDefault()}>
    <nav className="registration-seal-nav" aria-label={label}>
      <ol className="registration-seals">
        {stages.map(({ index, title }) => {
          const completed = completedSteps.has(index);
          const current = index === activeStep;
          const status = completed ? (ar ? "مكتمل" : "Completed") : index > lastAccessible ?
            (ar ? "مغلق" : "Locked") : current ? (ar ? "الحالي" : "Current") : (ar ? "قيد الانتظار" : "Pending");
          return <li key={index}>
            <button type="button" className="registration-seal" data-completed={completed}
              aria-label={`${index}. ${title} · ${status}`} aria-current={current ? "step" : undefined}
              disabled={index > lastAccessible || Boolean(saving)} onClick={() => setRequestedStep(index)}>
              <span aria-hidden="true">{completed ? "✓" : index}</span>
            </button>
          </li>;
        })}
      </ol>
    </nav>
    <div className="registration-stage-scroll" ref={viewport} role="region" aria-label={label} tabIndex={0}>
      <div className="registration-stage-width" ref={scrollContent}>
        <MembershipCard language={language} role={copy.title[role]}
          name={businessName.trim() || name.trim()} />
        <header className="registration-stage-header">
          <p aria-live="polite">{ar ? `${verifiedSteps} من ${finalStep} مكتملة` : `${verifiedSteps} of ${finalStep} completed`}</p>
          <h3 ref={heading} tabIndex={-1} id="registration-current-stage">{currentStage?.title}</h3>
        </header>
        {stages.map(({ index, content }) => <section key={index} className="registration-stage"
          hidden={index !== activeStep} inert={index !== activeStep}>
          <fieldset className="registration-stage-fields" disabled={index > lastAccessible || Boolean(receipt && index !== finalStep)}>{content}</fieldset>
        </section>)}
      </div>
    </div>
    <nav className="registration-stage-dock" aria-label={ar ? "التنقل بين الخطوات" : "Stage navigation"}>
      <div className="registration-stage-width">
        <button type="button" disabled={activeStep <= 1 || Boolean(saving)}
          onClick={() => setRequestedStep(activeStep - 1)}>{ar ? "السابق" : "Previous"}</button>
        <button type="button" disabled={activeStep >= lastAccessible || Boolean(saving)}
          onClick={() => setRequestedStep(activeStep + 1)}>{ar ? "التالي" : "Next"}</button>
        <ScrollToTop viewport={viewport} content={scrollContent}
          topLabel={ar ? "العودة إلى الأعلى" : "Back to top"} />
      </div>
    </nav>
  </form>;
}
