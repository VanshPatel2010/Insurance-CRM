import ReferralLedger from "@/components/ReferralLedger";

export default async function ReferralPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReferralLedger key={id} id={id} paymentsOnly />;
}
