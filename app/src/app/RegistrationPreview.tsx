"use client";
import businessActivities from "../../../shared/businessActivities.json";
import { useCallback, useRef, useState } from "react";
import { buildConsumerRegistration } from "../../../shared/consumerRegistrationForm.mjs";
import { submitRegistration } from "../../../shared/registrationClient.mjs";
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
  const [checked, setChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submissionStatus, setSubmissionStatus] = useState("");
  const submissionLock = useRef(false);
  const registrationEnabled = false;
  const approvedPolicyVersions: Record<string, string> = {};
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

  const emailReady = Boolean(verifiedEmail);
  const phoneReady = googleEnabled && !googlePending;
  const activeStep = !emailReady ? 1 : !phoneReady ? 2 : Math.max(3, draft?.step ?? 3);
  const addressStep = business || courier ? 5 : 4;
  const finalStep = addressStep + (business ? 2 : 1);
  const emailLabel = ar ? "توثيق البريد الإلكتروني" : "Email verification";
  const phoneLabel = ar ? "تفويض رقم الهاتف عبر البريد الإلكتروني" : "Email authorization for mobile number";
  const step = (index: number, title: string, content: React.ReactNode) => (
    <RegistrationStep key={index} enabled={googleEnabled} index={index} title={title} activeStep={activeStep} restoreStep={draft?.step} verifiedCount={Number(emailReady) + Number(phoneReady)}
      language={language} icon={index === 1 ? "email" : index === 2 ? "phone" : index === 3 ? "identity" : index === addressStep ? "location" : index === finalStep ? "review" : "business"} locked={(index === 2 && !emailReady) || (index >= 3 && googlePending)}>{content}</RegistrationStep>
  );

  return (
    <form className="safaqat-registration" method="dialog" autoComplete="off" dir={language === "ar" ? "rtl" : "ltr"}
      onInvalid={event => {
        if (event.target instanceof HTMLElement) {
          const details = event.target.closest("details");
          if (details) details.open = true;
        }
      }}
      onInput={() => {
        setChecked(false);
        setSubmissionStatus("");
      }}
      onSubmit={async event => {
        event.preventDefault();
        if (googlePending) return;

        if (!registrationEnabled || !consumer) {
          setChecked(true);
          return;
        }

        if (submissionLock.current) return;

        const input = buildConsumerRegistration(
          new FormData(event.currentTarget),
          language,
          approvedPolicyVersions
        );

        if (!input) {
          setSubmissionStatus(language === "ar"
            ? "يرجى استكمال البيانات وتأكيد الموقع والسياسات."
            : "Complete the required fields, location and policies.");
          return;
        }

        submissionLock.current = true;
        setSubmitting(true);
        setSubmissionStatus("");

        try {
          const result = await submitRegistration(input, {
            enabled: registrationEnabled
          });

          setSubmissionStatus(result.saved
            ? (language === "ar"
              ? "تم حفظ البيانات، ولم يتم تفعيل الحساب بعد."
              : "Details saved. Account not activated.")
            : (language === "ar"
              ? "تعذر حفظ البيانات. حاول مرة أخرى."
              : "Unable to save details. Please retry."));
        } catch {
          setSubmissionStatus(language === "ar"
            ? "تعذر الاتصال بالخادم."
            : "Unable to contact the server.");
        } finally {
          submissionLock.current = false;
          setSubmitting(false);
        }
      }}>
      {googleEnabled && <>
        <MembershipCard language={language} role={copy.title[role]} name={businessName.trim() || name.trim()} />
        <h3 className="registration-journey-heading"><JourneyIcon name="review" />{ar ? "خطوات استكمال التسجيل" : "Registration steps"}</h3>
        <div className="registration-journey-progress">
          <div className="registration-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={finalStep}
            aria-valuenow={Number(emailReady) + Number(phoneReady)} aria-label={ar ? "خطوات مكتملة" : "Completed steps"}>
            <i style={{ inlineSize: `${100 * (Number(emailReady) + Number(phoneReady)) / finalStep}%` }} />
          </div>
          <span>{ar ? `${Number(emailReady) + Number(phoneReady)} من ${finalStep}` : `${Number(emailReady) + Number(phoneReady)} of ${finalStep}`}</span>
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
        <fieldset className="registration-section registration-basic-section">
          <legend>{copy.basics}</legend>
          <label>{copy.name}<input name="fullName" required maxLength={150} value={name} onChange={event => setName(event.target.value)} /></label>
          <BirthDateFields language={language} initialDate={fields?.consumerBirthDate} />
          {consumer && <OptionalImagePicker language={language} label={copy.addImage} name="consumerProfileImage" />}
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
      <button type="submit" disabled={submitting || googlePending}>{copy.validate}</button>
      <p role="status">{submissionStatus || (checked ? copy.previewValidationOnly : "")}</p>
      </>)}
    </form>
  );
}
