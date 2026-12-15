export function deliverableProgress(item) {
  const activities = item.activities || [];
  const total = activities.length;
  const done = activities.filter(activity => activity.done).length;
  return { total, done, percent: total ? Math.round(done / total * 100) : 0 };
}

export function projectProgress(deliverables) {
  if (!deliverables.length) return 0;
  const sum = deliverables.reduce((total, item) => total + deliverableProgress(item).percent, 0);
  return Math.round(sum / deliverables.length);
}
