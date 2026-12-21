import TestPreview from '../../../components/TestPreview';

export default async function PreviewPage({ params }) {
  const { id } = await params;
  return <TestPreview id={id} />;
}
