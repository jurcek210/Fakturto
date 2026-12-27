type Props = {
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
};

export default function Pagination({ page, totalPages, onPage }: Props) {
  if (totalPages <= 1 && page <= 1) return null;
  return (
    <div className="pagination">
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        ← Nazaj
      </button>
      <span>
        Stran {page} / {Math.max(page, totalPages)}
      </span>
      <button
        type="button"
        disabled={page >= totalPages}
        onClick={() => onPage(page + 1)}
      >
        Naprej →
      </button>
    </div>
  );
}
