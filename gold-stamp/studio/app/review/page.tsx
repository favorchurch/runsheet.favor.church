import scenes from '../scenes.json';
export default function Page() {
  return (
    <main className="review">
      <h1>Runsheet Songs · R1</h1>
      <p>The song manager, issue 669. Made-up songs and people. Nothing saves, nothing reaches Rock. Home, Roster and Services in the navigation are the app's own fixture screens.</p>
      {Object.entries(scenes as Record<string, string[][]>).map(([group, list]) => (
        <section key={group}>
          <h2>{group}</h2>
          <ul>{list.map(([name, query]) => (<li key={name}><span>{name}</span><a href={'/songs' + (query ? '?' + query : '')}>Open</a></li>))}</ul>
        </section>
      ))}
      <section><h2>Around it</h2><ul><li><span>A service (the app's fixture)</span><a href="/services/501">Open</a></li><li><span>Services</span><a href="/services">Open</a></li></ul></section>
    </main>
  );
}
