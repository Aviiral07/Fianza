const crypto = require('crypto');

function computeEvidenceDigest(evidences) {
  const sorted = [...evidences].sort((a, b) => {
    const tA = new Date(a.createdAt).getTime();
    const tB = new Date(b.createdAt).getTime();
    if (tA !== tB) return tA - tB;
    return String(a._id || a.id || '').localeCompare(String(b._id || b.id || ''));
  });

  const payload = sorted.map((item) => `${item.kind}:${item.sha256}`).join('\n');
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

module.exports = { computeEvidenceDigest };
