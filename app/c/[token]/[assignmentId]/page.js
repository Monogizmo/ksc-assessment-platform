import CandidateTest from '../../../../components/CandidateTest';

export default async function PortalTestPage({ params }) {
  const { token, assignmentId } = await params;
  return <CandidateTest portalToken={token} assignmentId={assignmentId} />;
}
