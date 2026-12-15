import { useState, useEffect } from 'react'
import useInvestigationStore from '../../stores/investigationStore'
import './CreateInvestigationModal.css'

export default function CreateInvestigationModal({ isOpen, onClose }) {
  const createInvestigation = useInvestigationStore(s => s.createInvestigation)
  const [formData, setFormData] = useState({
    name: '', description: '', target_type: 'person', target_value: '', tags: ''
  })
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose()
    }
    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown)
      return () => document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  const handleChange = (e) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!formData.name.trim() || !formData.target_value.trim()) return
    setIsSubmitting(true)
    try {
      await createInvestigation(formData)
      setFormData({ name: '', description: '', target_type: 'person', target_value: '', tags: '' })
      onClose()
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">New Investigation</h2>
          <button className="modal-close btn btn-ghost btn-icon" onClick={onClose}>✕</button>
        </div>
        <form className="modal-form" onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="label">Investigation Name *</label>
            <input className="input" name="name" value={formData.name} onChange={handleChange} placeholder="e.g. Operation Nightfall" required />
          </div>
          <div className="form-group">
            <label className="label">Description</label>
            <textarea className="textarea" name="description" value={formData.description} onChange={handleChange} placeholder="Brief description of this investigation..." rows={3} />
          </div>
          <div className="form-group">
            <label className="label">Target Type</label>
            <select className="select" name="target_type" value={formData.target_type} onChange={handleChange}>
              <option value="person">👤 Person</option>
              <option value="username">🏷️ Username</option>
              <option value="email">✉️ Email</option>
              <option value="phone">📱 Phone</option>
            </select>
          </div>
          <div className="form-group">
            <label className="label">Target Value *</label>
            <input className="input" name="target_value" value={formData.target_value} onChange={handleChange} placeholder="e.g. suspicious-domain.com" required />
          </div>
          <div className="form-group">
            <label className="label">Tags</label>
            <input className="input" name="tags" value={formData.tags} onChange={handleChange} placeholder="Comma-separated: urgent, network" />
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
              {isSubmitting ? <span className="spinner" /> : null}
              {isSubmitting ? 'Creating...' : '✨ Create Investigation'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
