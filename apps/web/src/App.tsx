import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Network, Server, GitPullRequest, CheckCircle2, AlertOctagon, Plus, ArrowRight } from "lucide-react";

export function App() {
  const [selectedChangeId, setSelectedChangeId] = useState<string | null>(null);
  const [newChangeModal, setNewChangeModal] = useState<boolean>(false);
  const [reviewComment, setReviewComment] = useState<string>("");
  const [title, setTitle] = useState<string>("");
  const [summary, setSummary] = useState<string>("");
  const [candidateText, setCandidateText] = useState<string>("");
  const [selectedDevice, setSelectedDevice] = useState<string>("");

  const queryClient = useQueryClient();

  const { data: devices = [] } = useQuery({
    queryKey: ["devices"],
    queryFn: async () => {
      const res = await fetch("/api/devices");
      return res.json();
    }
  });

  const { data: changes = [] } = useQuery({
    queryKey: ["changes"],
    queryFn: async () => {
      const res = await fetch("/api/changes");
      return res.json();
    }
  });

  const { data: activeChange } = useQuery({
    queryKey: ["change", selectedChangeId],
    queryFn: async () => {
      if (!selectedChangeId) return null;
      const res = await fetch(`/api/changes/${selectedChangeId}`);
      return res.json();
    },
    enabled: !!selectedChangeId,
  });

  const createChangeMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await fetch("/api/changes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["changes"] });
      setNewChangeModal(false);
      setSelectedChangeId(data.id);
    }
  });

  const reviewMutation = useMutation({
    mutationFn: async ({ decision }: { decision: string }) => {
      const res = await fetch(`/api/changes/${selectedChangeId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          revisionId: activeChange.currentRevisionId,
          decision,
          comment: reviewComment || "Approved network change revision",
        }),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["change", selectedChangeId] });
      queryClient.invalidateQueries({ queryKey: ["changes"] });
      setReviewComment("");
    }
  });

  const outcomeMutation = useMutation({
    mutationFn: async ({ result }: { result: string }) => {
      const res = await fetch(`/api/changes/${selectedChangeId}/outcome`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          result,
          notes: "Applied candidate config outside app and verified BGP peering",
        }),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["change", selectedChangeId] });
      queryClient.invalidateQueries({ queryKey: ["changes"] });
    }
  });

  return (
    <div>
      <nav className="nav">
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <Network color="#06b6d4" size={24} />
          <h1 style={{ fontSize: "1.25rem", fontWeight: 700 }}>ChangeDeck</h1>
        </div>
      </nav>

      <main className="container">
        {!selectedChangeId ? (
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem" }}>
              <h2>Network Configuration Change Queue</h2>
              <button className="btn" onClick={() => {
                if (devices.length > 0) {
                  setSelectedDevice(devices[0].id);
                  setNewChangeModal(true);
                }
              }}>
                <Plus size={16} /> Plan New Change
              </button>
            </div>

            <div className="card">
              {changes.length === 0 ? (
                <p style={{ textAlign: "center", padding: "2rem", color: "var(--text-secondary)" }}>
                  No active change requests in queue.
                </p>
              ) : (
                changes.map((c: any) => (
                  <div key={c.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "1rem 0", borderBottom: "1px solid var(--border)" }}>
                    <div>
                      <h3 style={{ color: "var(--accent)", cursor: "pointer" }} onClick={() => setSelectedChangeId(c.id)}>
                        {c.title}
                      </h3>
                      <p style={{ fontSize: "0.85rem", color: "var(--text-secondary)" }}>Status: <span className={`badge badge-${c.status}`}>{c.status}</span></p>
                    </div>
                    <button className="btn btn-secondary" onClick={() => setSelectedChangeId(c.id)}>
                      Inspect Diff & Review
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div>
            <button className="btn btn-secondary" style={{ padding: "0.25rem 0.5rem", fontSize: "0.8rem", marginBottom: "1rem" }} onClick={() => setSelectedChangeId(null)}>
              ← Back to Changes
            </button>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem" }}>
              <div>
                <h2>{activeChange?.title}</h2>
                <span className={`badge badge-${activeChange?.status}`}>{activeChange?.status}</span>
              </div>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                {activeChange?.status === "in_review" && (
                  <>
                    <button className="btn" onClick={() => reviewMutation.mutate({ decision: "approved" })}>
                      <CheckCircle2 size={16} /> Approve Revision
                    </button>
                    <button className="btn btn-secondary" onClick={() => reviewMutation.mutate({ decision: "changes_requested" })}>
                      Request Changes
                    </button>
                  </>
                )}
                {activeChange?.status === "approved" && (
                  <button className="btn" onClick={() => outcomeMutation.mutate({ result: "applied" })}>
                    Record Outcome as Applied
                  </button>
                )}
              </div>
            </div>

            <div className="card">
              <h3>Baseline vs. Candidate Diff (Rev {activeChange?.currentRevision?.revisionNumber})</h3>
              <p style={{ fontSize: "0.85rem", color: "var(--text-secondary)", marginBottom: "1rem" }}>
                {activeChange?.currentRevision?.summary}
              </p>

              <div className="diff-container">
                {activeChange?.diffLines?.map((d: any, idx: number) => (
                  <div key={idx} className={`diff-line ${d.type}`}>
                    <span style={{ width: "2.5rem", userSelect: "none", color: "var(--text-secondary)" }}>{d.lineNumberOld || ""}</span>
                    <span style={{ width: "2.5rem", userSelect: "none", color: "var(--text-secondary)" }}>{d.lineNumberNew || ""}</span>
                    <span style={{ width: "1.5rem", userSelect: "none" }}>{d.type === 'added' ? '+' : d.type === 'removed' ? '-' : ' '}</span>
                    <span>{d.text}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {newChangeModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 }}>
            <div className="card" style={{ width: "100%", maxWidth: "550px" }}>
              <h3 style={{ marginBottom: "1rem" }}>Create Network Change Plan</h3>
              <div style={{ marginBottom: "1rem" }}>
                <label style={{ display: "block", fontSize: "0.85rem", color: "var(--text-secondary)", marginBottom: "0.25rem" }}>Target Device</label>
                <select className="input" value={selectedDevice} onChange={e => setSelectedDevice(e.target.value)}>
                  {devices.map((d: any) => (
                    <option key={d.id} value={d.id}>{d.hostname} ({d.platform})</option>
                  ))}
                </select>
              </div>
              <div style={{ marginBottom: "1rem" }}>
                <label style={{ display: "block", fontSize: "0.85rem", color: "var(--text-secondary)", marginBottom: "0.25rem" }}>Change Title</label>
                <input className="input" placeholder="e.g. Add IPv4 transit route prefix" value={title} onChange={e => setTitle(e.target.value)} />
              </div>
              <div style={{ marginBottom: "1rem" }}>
                <label style={{ display: "block", fontSize: "0.85rem", color: "var(--text-secondary)", marginBottom: "0.25rem" }}>Summary & Rollback Plan</label>
                <input className="input" placeholder="Rollback plan description" value={summary} onChange={e => setSummary(e.target.value)} />
              </div>
              <div style={{ marginBottom: "1.5rem" }}>
                <label style={{ display: "block", fontSize: "0.85rem", color: "var(--text-secondary)", marginBottom: "0.25rem" }}>Candidate Configuration</label>
                <textarea className="input mono" rows={6} placeholder="Paste candidate FRR/nftables config..." value={candidateText} onChange={e => setCandidateText(e.target.value)} />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem" }}>
                <button className="btn btn-secondary" onClick={() => setNewChangeModal(false)}>Cancel</button>
                <button className="btn" onClick={() => {
                  createChangeMutation.mutate({
                    deviceId: selectedDevice,
                    title: title || "BGP Prefix Route Update",
                    summary: summary || "Announce new IP block",
                    rollbackPlan: "Revert BGP network statement",
                    candidateText: candidateText || "router bgp 65001\n address-family ipv4 unicast\n  network 203.0.113.0/24\n  network 198.51.100.0/24\n exit-address-family\n!"
                  });
                }}>
                  Submit for Review
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
