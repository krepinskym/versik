import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

type Props = {children: ReactNode};
type State = {hasError: boolean};

export class AppErrorBoundary extends Component<Props, State> {
  state: State = {hasError: false};

  static getDerivedStateFromError(): State { return {hasError: true}; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Veršík se nepodařilo vykreslit.', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return <main className="loading-page px-6 text-center"><section className="panel mx-auto max-w-lg p-7"><h1 className="page-title">Stránku se nepodařilo načíst</h1><p className="muted mt-3">Došlo k chybě při načítání aplikace. Zkuste se vrátit na úvod nebo stránku obnovit.</p><div className="mt-5 flex justify-center gap-3"><Link className="action primary" to="/">Na úvod</Link><button className="action outline" onClick={() => window.location.reload()}>Obnovit stránku</button></div></section></main>;
  }
}
