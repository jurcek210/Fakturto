type Props = {
  result?: { failed?: boolean; data?: { items: unknown[] } };
  empty: string;
};

export default function ListState({ result, empty }: Props) {
  if (!result)
    return (
      <p role="status" className="loading">
        Nalaganje …
      </p>
    );
  if (result.failed)
    return (
      <p role="alert">Seznama ni bilo mogoče naložiti. Poskusite znova.</p>
    );
  if (!result.data?.items.length) return <p className="empty">{empty}</p>;
  return null;
}
