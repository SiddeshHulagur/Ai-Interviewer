import React, { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import Prism from 'prismjs';
import 'prismjs/components/prism-javascript';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-java';
import 'prismjs/themes/prism-tomorrow.css';

export default function CodeBlock({ language = 'javascript', code = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) Prism.highlightElement(ref.current);
  }, [language, code]);
  const lang = language?.toLowerCase() || 'javascript';
  return (
    <pre className="rounded-lg bg-black/40 border border-white/10 overflow-auto text-sm">
      <code ref={ref} className={`language-${lang}`}>{code}</code>
    </pre>
  );
}

CodeBlock.propTypes = {
  language: PropTypes.string,
  code: PropTypes.string,
};
