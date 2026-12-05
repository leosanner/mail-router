export function StatusScreen({ title, message }: { title?: string; message: string }) {
  return (
    <main className="centered">
      <section className="card" role="status">
        {title && <h1>{title}</h1>}
        <p>{message}</p>
      </section>
    </main>
  );
}
