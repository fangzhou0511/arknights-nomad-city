import { Component, type ReactNode } from "react";

type Props = {
  label: string;
  children: ReactNode;
  onClose?: () => void;
};

/** Keep the connected room mounted if an optional panel fails. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    console.error(this.props.label, error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    const { label, onClose } = this.props;
    return (
      <section
        className={onClose ? "panel-error-fallback" : "connection-screen"}
        role="alert"
      >
        <h2>{label}暂时无法显示</h2>
        <p>请刷新页面重试。联机对局将重新连接原房间。</p>
        <button className="primary-button" onClick={() => location.reload()}>
          刷新页面
        </button>
        {onClose && (
          <button className="secondary-button" onClick={onClose}>
            关闭窗口
          </button>
        )}
      </section>
    );
  }
}
