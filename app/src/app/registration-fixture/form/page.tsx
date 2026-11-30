"use client";

import { useState } from "react";
import type { Language } from "../../landingMessages";
import RegistrationPreview, { type RegistrationRole } from "../../RegistrationPreview";
import "../../RegistrationPreview.css";

export default function RegistrationAcceptanceFixture() {
  const [role, setRole] = useState<RegistrationRole>("courier");
  const [language, setLanguage] = useState<Language>("ar");
  const [vehicleType, setVehicleType] = useState("car");
  return <main className="registration-acceptance-fixture" dir={language === "ar" ? "rtl" : "ltr"}>
    <h1>SAFAQAT registration visual acceptance fixture</h1>
    <div className="registration-acceptance-fixture-controls">
      <label>Role<select value={role} onChange={event => setRole(event.target.value as RegistrationRole)}>
        <option value="courier">Courier</option><option value="merchant">Merchant</option><option value="supplier">Supplier</option>
        <option value="consumer">Consumer</option><option value="sales_representative">Company sales representative</option><option value="factory">Factory</option>
      </select></label>
      <label>Language<select value={language} onChange={event => setLanguage(event.target.value as Language)}>
        <option value="ar">Arabic</option><option value="en">English</option>
      </select></label>
      <label>Vehicle preview<select value={vehicleType} onChange={event => setVehicleType(event.target.value)}>
        <option value="rider">Motorcycle / tricycle</option><option value="car">Private car</option>
        <option value="truck">Transport vehicle</option><option value="bicycle">Bicycle</option>
      </select></label>
    </div>
    <RegistrationPreview key={`${role}-${language}-${vehicleType}`} role={role} language={language} initialVehicleType={vehicleType} preview />
  </main>;
}
