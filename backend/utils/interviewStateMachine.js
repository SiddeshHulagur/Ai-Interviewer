// Lightweight heuristic interview flow state machine to increase realism.
// Avoids extra model calls; derives phase transitions and a rolling candidate summary.

const PHASE_ORDER = ['warmup', 'core', 'deep-dive', 'wrap-up'];

function derivePhase(messageCount, existingPhase) {
  if (existingPhase === 'wrap-up') return 'wrap-up';
  if (messageCount >= 10) return 'wrap-up';
  if (messageCount >= 6) return 'deep-dive';
  if (messageCount >= 2) return 'core';
  return 'warmup';
}

function objectiveForPhase(phase) {
  switch (phase) {
    case 'warmup':
      return 'Build rapport and establish context of candidate background';
    case 'core':
      return 'Probe core competencies, decision-making, and collaboration examples';
    case 'deep-dive':
      return 'Stress-test depth: architecture trade-offs, failure scenarios, metrics';
    case 'wrap-up':
      return 'Summarize observed strengths/growth areas and ask for candidate questions';
    default:
      return 'Continue structured evaluation';
  }
}

// Simple rolling summary: extract salient nouns / verbs heuristically from last N user messages.
function buildCandidateSummary(history, maxMessages = 8) {
  const userTexts = history.filter(h => h.speaker !== 'ai').slice(-maxMessages).map(h => h.text || '');
  const joined = userTexts.join(' ').toLowerCase();
  if (!joined) return '';
  const tokens = joined
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length > 4 && t.length < 22);
  const freq = new Map();
  for (const t of tokens) freq.set(t, (freq.get(t) || 0) + 1);
  const ranked = [...freq.entries()]
    .filter(([w]) => !['about','their','which','would','could','there','maybe','think','doing','going'].includes(w))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([w]) => w);
  if (!ranked.length) return '';
  return `Themes so far: ${ranked.join(', ')}.`;
}

function updateInterviewState(prevState = {}, history = []) {
  const userMessageCount = history.filter(h => h.speaker !== 'ai').length;
  let phase = prevState.phase || 'warmup';
  phase = derivePhase(userMessageCount, phase);
  // Detect explicit user wrap request
  const lastUser = [...history].reverse().find(h => h.speaker !== 'ai');
  if (lastUser && /wrap ?up|summarize|final(ize)?/i.test(lastUser.text || '')) {
    phase = 'wrap-up';
  }
  const objective = objectiveForPhase(phase);
  const candidateSummary = buildCandidateSummary(history);
  return { ...prevState, phase, objective, candidateSummary };
}

module.exports = { updateInterviewState };
