import CandidateResult from '../../../components/CandidateResult';

export default async function ResultPage({ params }) {
  const { id } = await params;
  return <CandidateResult id={id} />;
}
