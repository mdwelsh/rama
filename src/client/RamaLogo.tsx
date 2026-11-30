export function RamaLogo({ subtitle = false }: { subtitle?: boolean }) {
  return <div className="brand" aria-label="Rama">
    <img className="rama-icon" src="/rama-icon.svg" alt=""/>
    <span className="brand-word">RAMA</span>
    {subtitle&&<small>VIDEO STUDIO</small>}
  </div>;
}
