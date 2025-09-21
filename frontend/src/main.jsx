import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import ToastProvider from './components/ToastProvider.jsx'

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, err: null };
  }
  static getDerivedStateFromError(err) { return { hasError: true, err }; }
  componentDidCatch(err, info) { if (process?.env?.NODE_ENV !== 'production') console.error('ErrorBoundary:', err, info); }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-900 text-slate-100">
          <div className="p-6 rounded-xl bg-white/5 border border-white/10">
            <div className="text-lg font-semibold mb-2">Something went wrong.</div>
            <div className="text-sm opacity-80">Try reloading the page.</div>
          </div>
        </div>
      );
    }
  return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <ToastProvider>
        <App />
      </ToastProvider>
    </ErrorBoundary>
  </React.StrictMode>,
)
