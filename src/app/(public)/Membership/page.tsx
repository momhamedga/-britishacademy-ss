import MembershipClientWrapper from "@/components/membership/MembershipClientWrapper";

export const metadata = {
  title: 'British Academy Membership',
  description: 'Explore British Academy membership options.',
};

export default function MembershipPage() {
  return (
    <main className="relative min-h-screen">
       <MembershipClientWrapper />
    </main>
  );
}