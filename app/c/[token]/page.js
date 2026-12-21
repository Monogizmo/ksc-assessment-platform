import CandidatePortal from '../../../components/CandidatePortal';

export default async function PortalPage({ params }) {
  const { token } = await params;
  return <CandidatePortal token={token} />;
}
