import { Component, type ReactNode } from 'react';

/** Beklenmedik hatada boş sayfa yerine açıklama gösterir; kayıtlar cihazda durduğu için yenilemek güvenlidir. */
export class ErrorScreen extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="shell">
        <div className="page" style={{ paddingTop: 80 }}>
          <h1>Bir şey ters gitti</h1>
          <p>Verdiğin notlar bu cihazda duruyor. Sayfayı yenile; sürerse aşağıdaki metni Claude Code’a ilet.</p>
          <p>
            <code>{this.state.error.message}</code>
          </p>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              Yenile
            </button>
          </div>
        </div>
      </div>
    );
  }
}
