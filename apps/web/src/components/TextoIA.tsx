import { Fragment, type ReactNode } from 'react';

/** Muestra texto de la IA con formato mínimo seguro: **negritas**, listas con "- " y párrafos. Sin HTML. */
export default function TextoIA({ texto }: { texto: string }) {
  const negritas = (s: string): ReactNode[] => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
    p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : <Fragment key={i}>{p}</Fragment>);
  const bloques: ReactNode[] = [];
  let lista: string[] = [];
  const cerrarLista = () => {
    if (lista.length) bloques.push(<ul key={`l${bloques.length}`} className="ml-5 list-disc space-y-0.5">{lista.map((x, i) => <li key={i}>{negritas(x)}</li>)}</ul>);
    lista = [];
  };
  for (const linea of texto.split('\n')) {
    const t = linea.trim();
    if (/^[-*•]\s+/.test(t)) { lista.push(t.replace(/^[-*•]\s+/, '')); continue; }
    cerrarLista();
    if (t) bloques.push(<p key={`p${bloques.length}`}>{negritas(t.replace(/^#+\s*/, ''))}</p>);
  }
  cerrarLista();
  return <div className="space-y-2 leading-relaxed">{bloques}</div>;
}
