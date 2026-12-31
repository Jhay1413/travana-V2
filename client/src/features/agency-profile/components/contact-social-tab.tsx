import type { ProfileFieldKey, ProfileFormState } from "../lib/profile-form";
import { FieldSection, type FieldSpec } from "./field-section";

const REACH: readonly FieldSpec[] = [
  { key: "profile.phone", label: "Main phone number", testId: "input-profile-phone", maxLength: 40 },
  { key: "profile.whatsappNumber", label: "WhatsApp number", help: "Shown as a chat button on the Customer Hub", placeholder: "07…", testId: "input-profile-whatsappNumber", maxLength: 40, needed: true },
  { key: "profile.email", label: "Main email", type: "email", testId: "input-profile-email", maxLength: 200 },
  { key: "profile.website", label: "Website", testId: "input-profile-website", maxLength: 200 },
  { key: "profile.emergencyPhone", label: "Out-of-hours emergency number", help: "For clients who are abroad", testId: "input-profile-emergencyPhone", maxLength: 40, needed: true },
  { key: "profile.complaintsEmail", label: "Complaints email", help: "Optional", type: "email", testId: "input-profile-complaintsEmail", maxLength: 200 },
];

const SOCIAL: readonly FieldSpec[] = [
  { key: "social.facebook", label: "Facebook page", placeholder: "facebook.com/…", testId: "input-social-facebook", maxLength: 500 },
  { key: "social.instagram", label: "Instagram", placeholder: "@…", testId: "input-social-instagram", maxLength: 500 },
  { key: "social.tiktok", label: "TikTok", placeholder: "@…", testId: "input-social-tiktok", maxLength: 500 },
  { key: "social.youtube", label: "YouTube", placeholder: "youtube.com/@…", testId: "input-social-youtube", maxLength: 500 },
  { key: "social.linkedin", label: "LinkedIn", placeholder: "linkedin.com/company/…", testId: "input-social-linkedin", maxLength: 500 },
  { key: "social.reviews", label: "Reviews page", help: "Google or Trustpilot link, used in review requests", testId: "input-social-reviews", maxLength: 500 },
];

interface ContactSocialTabProps {
  form: ProfileFormState;
  onChange: (key: ProfileFieldKey, value: string) => void;
}

export function ContactSocialTab({ form, onChange }: ContactSocialTabProps) {
  return (
    <div className="flex flex-col gap-5">
      <FieldSection title="How clients reach you" sub="Used on quotes, emails and the Customer Hub." fields={REACH} form={form} onChange={onChange} />
      <FieldSection title="Social and reviews" sub="Shown as icons in email footers and on the Customer Hub." fields={SOCIAL} form={form} onChange={onChange} />
    </div>
  );
}
