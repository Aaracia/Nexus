import React, { useState, useEffect } from "react";
import "./PlaybooksModal.css";

export default function PlaybooksModal({ investigationId, selectedNode, onClose }) {
  const [playbooks, setPlaybooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    fetchPlaybooks();
  }, [selectedNode]);

  const fetchPlaybooks = async () => {
    try {
      const url = `/api/investigations/${investigationId}/playbooks`;
      const response = await fetch(url);
      if (!response.ok) throw new Error("Erreur de chargement des playbooks");
      const data = await response.json();
      setPlaybooks(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLaunch = async (playbookId) => {
    try {
      const url = `/api/investigations/${investigationId}/playbooks/run`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playbook_id: playbookId })
      });
      if (!response.ok) throw new Error("Erreur au lancement du playbook");
      onClose(); // Ferme la modal si succès
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) return <div className="playbooks-modal-overlay"><div className="playbooks-modal">Chargement...</div></div>;

  return (
    <div className="playbooks-modal-overlay">
      <div className="playbooks-modal">
        <header className="playbooks-modal-header">
          <h2>📚 Moteur de Playbooks</h2>
          <button className="close-btn" onClick={onClose}>&times;</button>
        </header>

        <div className="playbooks-modal-body">
          <p className="playbooks-intro">
            Un Playbook est un scénario d'enquête automatisé. Il enchaîne intelligemment plusieurs outils OSINT en plusieurs étapes pour corréler les données à votre place.
          </p>

          {error && <div className="playbooks-error">{error}</div>}

          <div className="playbooks-list">
            {playbooks.map(pb => {
              // Vérifie si le playbook est pertinent pour le nœud actuellement sélectionné
              const isRecommended = selectedNode && pb.allowed_root_types.includes(selectedNode.node_type);

              return (
                <div key={pb.id} className={`playbook-card ${isRecommended ? "recommended" : ""}`}>
                  {isRecommended && <span className="playbook-badge">Recommandé pour {selectedNode.node_type}</span>}
                  <h3>{pb.name}</h3>
                  <p className="playbook-desc">{pb.description}</p>
                  
                  <div className="playbook-steps">
                    <strong>Étapes d'exécution :</strong>
                    <ol>
                      {pb.steps.map((step, idx) => (
                        <li key={idx}>
                          {step.description}
                          <div className="playbook-actions-list">
                            {step.actions.map(a => a.tool).join(" ➔ ")}
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>

                  <button className="playbook-launch-btn" onClick={() => handleLaunch(pb.id)}>
                    Lancer ce Playbook
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
