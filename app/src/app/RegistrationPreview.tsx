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

  const policies = [copy.terms, copy.privacy, copy.commission];
  const applicablePolicies = [...policies, ...(!courier ? [copy.sales] : []), ...(courier || consumer ? [copy.deliveryPolicy] : [])];

  const [basicSaved, setBasicSaved] = useState(
    fields?.basicConfirmed === "1"
  );
  const [basicSaving, setBasicSaving] = useState(false);
  const [basicStatus, setBasicStatus] = useState("");
  const hasBasics = consumer || role === "merchant";
  const emailReady = Boolean(verifiedEmail);
  const phoneReady = googleEnabled && !googlePending;
  const activeStep = !emailReady ? 1 : !phoneReady ? 2 :
    hasBasics && !basicSaved ? 3 :
    Math.max(hasBasics ? 4 : 3, draft?.step ?? 3);
  const verifiedSteps = Number(emailReady) + Number(phoneReady) +
    Number(phoneReady && hasBasics && basicSaved);

  function confirmBasics(event: React.MouseEvent<HTMLButtonElement>) {
    const section = event.currentTarget.closest("fieldset");
    const birth = section?.querySelector<HTMLInputElement>(
      'input[name="consumerBirthDate"]'
    );
    if (!name.trim() || !birth?.value) {
      setBasicStatus(ar
        ? "استكمل الاسم وتاريخ الميلاد الصحيح أولًا."
        : "Complete your name and valid date of birth first.");
      return;
    }
    if (!draft || !phoneReady || basicSaving) return;

    setBasicSaving(true);
    setBasicStatus("");
    const form = event.currentTarget.closest("form");
    const handled = form?.dispatchEvent(new CustomEvent(
      "safaqat-confirm-basics", {
        cancelable: true,
        detail: {
          done: (ok: boolean) => {
            setBasicSaving(false);
            setBasicSaved(ok);
            setBasicStatus(ok ? "" : ar
              ? "تعذر حفظ البيانات. أعد المحاولة."
              : "Could not save your information. Please retry.");
          }
        }
      }
    ));
    if (handled !== false) {
      setBasicSaving(false);
      setBasicStatus(ar
        ? "خدمة حفظ البيانات غير متاحة."
        : "Draft storage is unavailable.");
    }
  }
  const addressStep = business || courier ? 5 : 4;
  const finalStep = addressStep + (business ? 2 : 1);
  const emailLabel = ar ? "توثيق البريد الإلكتروني" : "Email verification";
  const phoneLabel = ar ? "تفويض رقم الهاتف عبر البريد الإلكتروني" : "Email authorization for mobile number";
  const step = (index: number, title: string, content: React.ReactNode) => (
    <RegistrationStep key={index} enabled={googleEnabled} index={index} title={title} activeStep={activeStep} restoreStep={activeStep} verifiedCount={verifiedSteps}
      language={language} icon={index === 1 ? "email" : index === 2 ? "phone" : index === 3 ? "identity" : index === addressStep ? "location" : index === finalStep ? "review" : "business"} locked={(index === 2 && !emailReady) || (index >= 3 && googlePending) || (hasBasics && index > 3 && !basicSaved)}>{content}</RegistrationStep>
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
          disabled={basicSaving}
          onInput={() => setBasicSaved(false)}>
          <legend>{copy.basics}</legend>
          <label>{copy.name}<input name="fullName" required maxLength={150} value={name} onChange={event => setName(event.target.value)} /></label>
          <BirthDateFields language={language}
            initialDate={fields?.consumerBirthDate}
            onDateChange={() => setBasicSaved(false)} />
          {consumer && <OptionalImagePicker language={language} label={copy.addImage} name="consumerProfileImage" />}
          <input type="hidden" name="basicConfirmed"
            value={basicSaved ? "1" : ""} />
          <button type="button" className="registration-confirm-basics"
            disabled={!draft || !phoneReady || basicSaving || basicSaved}
            onClick={confirmBasics}>
            {basicSaved ? (ar ? "✓ تم حفظ البيانات" : "✓ Information saved")
              : basicSaving ? (ar ? "جارٍ الحفظ…" : "Saving…")
              : (ar ? "تأكيد البيانات" : "Confirm information")}
          </button>
          {basicStatus && <p role="status">{basicStatus}</p>}
        </fieldset>
      </> : identity ? <fieldset className="registration-section registration-identity-section">
        <legend>{copy.personalVerification}</legend>
        <RegistrationCamera language={language} items={cameraItems} />
        <VerificationDossier role={role} language={language} vehicleType="" section="identity"
          afterBirth={courier ? <OptionalImagePicker language={language} label={copy.addImage} name="courierProfileImage" /> : undefined} />
      </fieldset> : <p>{copy.preview}</p>)}

      {business && step(4, copy.business, <fieldset className="registration-section registration-business-section">
        <legend>{copy.business}</legend>
        <label>{copy.businessName}<input name="businessName" required maxLength={150} value={businessName} onChange={event => setBusinessName(event.target.value)} /></label>
        <SelectionList label={copy.businessType} value={businessType} options={businessTypes.map(item => ({ value: item.id, label: item[language] }))}
          onChange={setBusinessType} language={language} placeholder={copy.select} required />
        <input type="hidden" name="activityCode" value={businessType} />
        <label>{copy.premises}<input name="premisesAddress" defaultValue={fields?.premisesAddress} required maxLength={300} /></label>
        <label className="registration-disabled-field">{copy.commercialRegister}<input disabled value={copy.notActive} readOnly /></label>
        <label className="registration-disabled-field">{copy.taxCard}<input disabled value={language === "ar" ? "غير منشطة" : copy.notActive} readOnly /></label>
      </fieldset>)}

      {courier && step(4, copy.vehicleVerification, <fieldset className="registration-section registration-vehicle-section">
        <legend>{copy.vehicleVerification}</legend>
        <SelectionList id="courier-vehicle" label={copy.vehicle} value={vehicleType} options={vehicleTypes(language)}
          onChange={value => setVehicleType(value)} language={language} placeholder={copy.select} required />
        <input type="hidden" name="vehicleType" value={vehicleType} />
        {vehicleType && vehicleType !== "bicycle" && <>
          {vehicleType === "car" || vehicleType === "truck" ? <p className="registration-ownership-review" role="status">{copy.manualOwnershipReview}</p> : null}
          <RegistrationPlateArtwork key={vehicleType} editable kind={vehicleType === "rider" ? "compact" : "wide"}
            image={`/images/vehicle-plates/${vehicleType === "rider" ? "motorcycle-light-blue" : vehicleType === "car" ? "car-blue" : "transport-red"}.png`}
            alt={copy.plate} lettersLabel={copy.plateLetters} digitsLabel={copy.plateDigits} />
          <ContextHelp label={copy.help} text={copy.plateHelp} />
          <RegistrationCamera key={`vehicle-captures-${vehicleType}`} language={language} items={vehicleItems} />
          <VerificationDossier
            key={`vehicle-dossier-${vehicleType}`}
            role={role}
            language={language}
            vehicleType={vehicleType}
            section="vehicle"
          />
        </>}
      </fieldset>)}

      {step(addressStep, copy.location, <>
      <RegistrationLocation language={language} initial={fields} />
      {!consumer && <div className="registration-coverage"><strong>{copy.coverage}</strong><p>{copy.coverageHint}</p></div>}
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
        </fieldset>)}
      {step(finalStep, ar ? "مراجعة وإنهاء التسجيل" : "Review registration", <>
      <fieldset className="registration-section registration-policies-section">
        <legend>{copy.policies}</legend>
        <ul>{applicablePolicies.map(policy => <li key={policy}>{policy}</li>)}</ul>
        <p>{copy.policyHint}</p>
      </fieldset>
      <p className="registration-preview-warning" role="note">{copy.preview}</p>
      </>)}
    </form>
  );
}
