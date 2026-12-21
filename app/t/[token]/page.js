import CandidateTest from '../../../components/CandidateTest';

export default async function CandidatePage({ params }) {
  const { token } = await params;
  return <CandidateTest token={token} />;
}
