"use client";
import businessActivities from "../../../shared/businessActivities.json";
import { useCallback, useState } from "react";
import type { Language } from "./landingMessages";
import { registrationMessages } from "./registrationMessages";
import BirthDateFields from "./BirthDateFields";
import RegistrationLocation from "./RegistrationLocation";
import RegistrationCamera from "./RegistrationCamera";
import VerificationDossier from "./VerificationDossier";
import RegistrationPlateArtwork from "./RegistrationPlateArtwork";
import SelectionList from "./SelectionList";
import OptionalImagePicker from "./OptionalImagePicker";
import { PhoneVerification, GmailVerification } from "./ContactVerification";
import ContextHelp from "./ContextHelp";
import EmailPhoneAuthorization from "./EmailPhoneAuthorization";
import "./RegistrationPreview.css";
import RegistrationStep from "./RegistrationStep";
import type { Draft } from "./RegistrationDraft";
import MembershipCard, { JourneyIcon } from "./MembershipCard";

export type RegistrationRole = keyof typeof registrationMessages.ar.title;

const vehicleTypes = (language: Language) => {
  const copy = registrationMessages[language];
  return [
    { value: "truck", label: copy.truck }, { value: "car", label: copy.car },
    { value: "rider", label: copy.rider }, { value: "bicycle", label: copy.bicycle },
  ];
};

export default function RegistrationPreview({ role, language, initialVehicleType = "", googleEnabled = false, verifiedEmail = "", canRestartEnrollment = false, draft }: {
  role: RegistrationRole; language: Language; initialVehicleType?: string; googleEnabled?: boolean; verifiedEmail?: string;
  canRestartEnrollment?: boolean; draft?: Draft;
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
  const onPhoneAuthorized = useCallback((phone: string | null) => {
    setAuthorization(phone ? { email: verifiedEmail, phone } : null);
  }, [verifiedEmail]);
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
  const hasBasics = consumer || role === "merchant";
  const emailReady = Boolean(verifiedEmail);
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
  const firstIncomplete = Array.from({ length: finalStep }, (_, i) => i + 1)
    .find(index => !completedSteps.has(index)) ?? finalStep;
  const activeStep = phoneReady ? (requestedStep ?? firstIncomplete) : emailReady ? 2 : 1;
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
            const next = form.querySelector<HTMLDetailsElement>(`details[data-step="${nextStep}"]:not([hidden])`);
            if (next) {
              const current = fieldset?.closest("details");
              if (current) current.open = false;
              next.open = true;
              next.querySelector("summary")?.focus();
            }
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
  const step = (index: number, title: string, content: React.ReactNode) => (
    <RegistrationStep key={index} enabled={googleEnabled} index={index} title={title} activeStep={activeStep} restoreStep={activeStep} completed={completedSteps.has(index)}
      language={language} icon={index === 1 ? "email" : index === 2 ? "phone" : index === 3 ? "identity" : index === addressStep ? "location" : index === finalStep ? "review" : "business"} locked={(index === 2 && !emailReady) || (index >= 3 && googlePending) || (index >= 3 && unsupported)}>{content}</RegistrationStep>
  );

  return (
    <form className="safaqat-registration" method="dialog" autoComplete="off" dir={language === "ar" ? "rtl" : "ltr"}
      onInvalid={event => {
        if (event.target instanceof HTMLElement) {
          const details = event.target.closest("details");
          if (details) details.open = true;
        }
      }}
      onSubmit={event => event.preventDefault()}>
      {googleEnabled && <>
        <MembershipCard language={language} role={copy.title[role]} name={businessName.trim() || name.trim()} />
        <h3 className="registration-journey-heading"><JourneyIcon name="review" />{ar ? "خطوات استكمال التسجيل" : "Registration steps"}</h3>
        <div className="registration-journey-progress">
          <div className="registration-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={finalStep}
            aria-valuenow={verifiedSteps} aria-label={ar ? "خطوات مكتملة" : "Completed steps"}>
            <i style={{ inlineSize: `${100 * verifiedSteps / finalStep}%` }} />
          </div>
          <span>{ar ? `${verifiedSteps} من ${finalStep}` : `${verifiedSteps} of ${finalStep}`}</span>
        </div>
      </>}
      {step(1, emailLabel, <fieldset className="registration-section registration-gmail-section">
        <legend>{googleEnabled ? (language === "ar" ? "توثيق البريد الإلكتروني (مطلوب)" : "Email verification (required)") : copy.gmailVerification}</legend>
        <GmailVerification language={language} optional={!googleEnabled} googleEnabled={googleEnabled}
          verifiedEmail={verifiedEmail} canRestartEnrollment={canRestartEnrollment} />
      </fieldset>)}
      {step(2, phoneLabel, <fieldset className="registration-section registration-phone-section">
        <legend>{googleEnabled
          ? (language === "ar" ? "تفويض رقم الهاتف عبر البريد الإلكتروني" : "Email authorization for mobile number")
          : copy.phoneVerification}</legend>
        {googleEnabled ? <EmailPhoneAuthorization key={verifiedEmail} language={language} verified={Boolean(verifiedEmail)}
            onAuthorized={onPhoneAuthorized} initialPhone={fields?.draftPhone} />
          : <PhoneVerification language={language} />}
      </fieldset>)}

      {step(3, consumer || role === "merchant" ? copy.basics : copy.personalVerification, consumer || role === "merchant" ? <>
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
      </fieldset> : <p>{copy.preview}</p>)}

      {business && step(4, copy.business, <fieldset className="registration-section registration-business-section" disabled={Boolean(saving)}>
        <legend>{copy.business}</legend>
        <label>{copy.businessName}<input name="businessName" required maxLength={150} value={businessName} onChange={event => { setBusinessName(event.target.value); invalidate("business"); }} /></label>
        <SelectionList label={copy.businessType} value={businessType} options={businessTypes.map(item => ({ value: item.id, label: item[language] }))}
          onChange={value => { setBusinessType(value); invalidate("business"); }} language={language} placeholder={copy.select} required />
        <input type="hidden" name="activityCode" value={businessType} />
        <label>{copy.premises}<input name="premisesAddress" defaultValue={fields?.premisesAddress} onChange={() => invalidate("business")} required maxLength={300} /></label>
        <label className="registration-disabled-field">{copy.commercialRegister}<input disabled value={copy.notActive} readOnly /></label>
        <label className="registration-disabled-field">{copy.taxCard}<input disabled value={language === "ar" ? "غير منشطة" : copy.notActive} readOnly /></label>
        {sectionButton("business", addressStep)}
      </fieldset>)}

      {courier && step(4, copy.delivery, <fieldset className="registration-section registration-vehicle-section" disabled={Boolean(saving)} onInput={() => invalidate("vehicle")}>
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
      </fieldset>)}

      {courier && vehicleType !== "bicycle" && step(5, copy.vehicleVerification,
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
        </fieldset>)}

      {step(addressStep, copy.location, <>
      <RegistrationLocation language={language} initial={fields} disabled={Boolean(saving)}
        onEdit={() => invalidate("location")}
        confirmation={sectionButton("location", business ? addressStep + 1 : finalStep,
          ar ? "حفظ وتأكيد الموقع" : "Save and Confirm Location")} />
      {!consumer && <div className="registration-coverage"><strong>{copy.coverage}</strong><p>{copy.coverageHint}</p>{unavailableButton(ar ? "إعداد نطاق الخدمة غير متاح حاليًا." : "Service coverage setup is currently unavailable.")}</div>}
      </>)}
      {business && step(addressStep + 1, ar ? "المرفقات الاختيارية" : "Optional attachments",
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
        </fieldset>)}
      {step(finalStep, ar ? "قبول السياسات" : "Policy Acceptance", <>
        <fieldset className="registration-section registration-policies-section">
          <legend>{ar ? "قبول السياسات" : "Policy Acceptance"}</legend>
          <ul>{policies.map(policy => <li key={policy}>{policy}</li>)}</ul>
          <p>{copy.policyHint}</p>
          <p role="note">{ar ? "إرسال التسجيل غير متاح. يلزم نشر السياسات المعتمدة وإتاحة التحقق المطلوب للحساب."
            : "Registration submission is unavailable until approved policies are published and the required account verification is available."}</p>
          <label><input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />
            {ar ? "أوافق على جميع الشروط والأحكام والسياسات المذكورة أعلاه"
              : "I agree to all the terms and policies listed above."}</label>
          <button type="button" className="registration-confirm-basics" disabled>
            {ar ? "تأكيد الموافقة وإنهاء التسجيل" : "Confirm Agreement and Complete Registration"}
          </button>
        </fieldset>
      </>)}
      {unsupported && <p role="note">{ar ? "متطلبات التسجيل والتفعيل لهذا الدور بانتظار الاعتماد."
        : "Registration and activation requirements for this role are awaiting approval."}</p>}
    </form>
  );
}
