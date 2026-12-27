type Props = {
  result?: { failed?: boolean; data?: { items: unknown[] } };
  empty: string;
  loading?: string;
  error?: string;
};

export default function ListState({
  result,
  empty,
  loading = "Nalaganje …",
  error = "Seznama ni bilo mogoče naložiti. Poskusite znova.",
}: Props) {
  if (!result)
    return (
      <p role="status" className="loading">
        {loading}
      </p>
    );
  if (result.failed) return <p role="alert">{error}</p>;
  if (!result.data?.items.length) return <p className="empty">{empty}</p>;
  return null;
}
