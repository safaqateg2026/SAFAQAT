"use client";
import { useState } from "react";
import type { Language } from "./landingMessages";
import { registrationMessages } from "./registrationMessages";
import SelectionList from "./SelectionList";
import ContextHelp from "./ContextHelp";
import { getDaysInMonth, isEligibleBirthDate, getEgyptToday, getLatestBirthYear } from "../../../shared/registrationRules.mjs";

export type RegistrationBirthRole = "consumer" | "retailer" | "supplier" | "courier";

export default function BirthDateFields({ language, role, initialDate, onDateChange }: {
  language: Language; role: RegistrationBirthRole; initialDate?: string; onDateChange?: () => void
}) {
  const copy = registrationMessages[language];
  const [year, setYear] = useState(Number(initialDate?.split("-")[0]) || 0);
  const [month, setMonth] = useState(Number(initialDate?.split("-")[1]) || 0);
  const [day, setDay] = useState(Number(initialDate?.split("-")[2]) || 0);
  const [dateMessage, setDateMessage] = useState("");
  const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => index + from);
  const months = numbers(1, 12);
  const today = getEgyptToday();
  const years = numbers(1, getLatestBirthYear(role, today)).reverse();
  const valid = isEligibleBirthDate(role, year, month, day, today);
  const days = numbers(1, getDaysInMonth(year, month));
  function changeMonth(value: string) {
    onDateChange?.();
    const next = Number(value); setMonth(next);
    if (day > getDaysInMonth(year, next)) { setDay(0); setDateMessage(copy.invalidDateReset); }
  }
  function changeYear(value: string) {
    onDateChange?.();
    const next = Number(value); setYear(next);
    if (day > getDaysInMonth(next, month)) { setDay(0); setDateMessage(copy.invalidDateReset); }
  }
  return <div className="registration-birth" role="group" aria-label={copy.birth}>
    <SelectionList label={copy.day} value={day ? String(day) : ""} options={days.map(value => ({ value: String(value), label: String(value) }))}
      onChange={value => { onDateChange?.(); setDay(Number(value)); setDateMessage(""); }} language={language} placeholder={copy.select} required />
    <SelectionList label={copy.month} value={month ? String(month) : ""} options={months.map(value => ({ value: String(value), label: String(value) }))}
      onChange={changeMonth} language={language} placeholder={copy.select} required />
    <SelectionList searchable label={copy.year} value={year ? String(year) : ""} options={years.map(value => ({ value: String(value), label: String(value) }))}
      onChange={changeYear} language={language} placeholder={copy.select} required />
    <input type="hidden" name="consumerBirthDate" value={valid ? `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : ""} />
    <ContextHelp label={copy.help} text={role === "consumer" ? copy.consumerBirthHelp : language === "ar"
      ? "اختر تاريخ الميلاد بدقة كما هو مطلوب لفئتك."
      : "Enter your date of birth accurately for your subscriber role."} />
    {dateMessage && <small role="status" className="registration-date-feedback">{dateMessage}</small>}
  </div>;
}
