import { Card } from "@/components/ui/card";

/** Shown when a platform admin opens an agency page with no organisation in context (HTTP 403). */
export function NoOrganisationCard({ page, testId }: { page: string; testId: string }) {
  return (
    <Card className="mx-auto mt-4 max-w-lg p-6 text-center" data-testid={testId}>
      <h2 className="text-base font-semibold">This {page} needs an organisation</h2>
      <p className="mt-1 text-[13px] text-social-muted">Platform admins: open an agency from All Agencies.</p>
    </Card>
  );
}
