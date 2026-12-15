import { create } from 'zustand';
import api from '../utils/api';

/* ═══════════════════════════════════════════════════════════════
   MOCK DATA — used when the backend is unavailable
   ═══════════════════════════════════════════════════════════════ */

const MOCK_INVESTIGATIONS = [
  {
    id: '2',
    name: 'Identity Trace - JDoe',
    description: 'Cross-platform username investigation',
    status: 'active',
    target_type: 'username',
    target_value: 'johndoe_42',
    created_at: '2025-07-09T15:00:00Z',
    updated_at: '2025-07-11T10:00:00Z',
    node_count: 8,
    edge_count: 11,
    tags: 'identity',
  },
  {
    id: '3',
    name: 'Email Trace Analysis',
    description: 'Playbook run on a personal email target',
    status: 'completed',
    target_type: 'email',
    target_value: 'target@example.com',
    created_at: '2025-07-01T09:00:00Z',
    updated_at: '2025-07-05T18:00:00Z',
    node_count: 23,
    edge_count: 34,
    tags: 'identity',
  },
];

const MOCK_GRAPH_DATA = {
  nodes: [
    { id: 'n4', node_type: 'person', label: 'John Doe', value: 'John Doe', x: 400, y: 300, confidence: 1.0, source_tool: 'manual' },
    { id: 'n5', node_type: 'username', label: '@johndoe_42', value: 'johndoe_42', x: 180, y: 400, confidence: 0.85, source_tool: 'manual' },
    { id: 'n7', node_type: 'phone', label: '+33 6 12 34 56', value: '+33612345678', x: 320, y: 480, confidence: 0.5, source_tool: 'pii_extractor' },
    { id: 'n8', node_type: 'social_profile', label: 'Twitter @jdoe', value: 'https://twitter.com/jdoe', x: 100, y: 250, confidence: 0.9, source_tool: 'maigret' },
  ],
  edges: [
    { id: 'e4', source_node_id: 'n4', target_node_id: 'n5', relationship: 'uses', label: '' },
    { id: 'e5', source_node_id: 'n5', target_node_id: 'n8', relationship: 'has_profile', label: '' },
    { id: 'e7', source_node_id: 'n4', target_node_id: 'n7', relationship: 'mentions_phone', label: '' },
  ],
};

/* ═══════════════════════════════════════════════════════════════
   ZUSTAND STORE
   ═══════════════════════════════════════════════════════════════ */

const useInvestigationStore = create((set, get) => ({
  /* ── State ─────────────────────────────────────────────── */
  investigations: [],
  currentInvestigation: null,
  graphData: { nodes: [], edges: [] },
  auditLogs: [],
  runningTools: [], // tracks active tool executions: [{ tool: 'maigret', node_id: '...' }]
  playbookProgress: null, // { message, step_index, total_steps, status }
  isLoading: false,
  selectedNodeId: null,
  error: null,
  minConfidence: 0,
  crossValidation: false,

  /* ── Helpers ───────────────────────────────────────────── */
  setMinConfidence: (val) => set({ minConfidence: val }),
  setCrossValidation: (val) => set({ crossValidation: val }),

  /* ── Helpers ───────────────────────────────────────────── */
  _setLoading: (isLoading) => set({ isLoading }),
  _setError: (error) => set({ error }),
  clearError: () => set({ error: null }),

  _addRunningTool: (toolName, nodeId) => {
    set((state) => {
      const exists = state.runningTools.some(t => t.tool === toolName && t.node_id === nodeId);
      if (exists) return state;
      return {
        runningTools: [...state.runningTools, { tool: toolName, node_id: nodeId }],
      };
    });
  },

  _removeRunningTool: (toolName, nodeId) => {
    set((state) => ({
      runningTools: state.runningTools.filter(
        (t) => !(t.tool === toolName && t.node_id === nodeId)
      ),
    }));
  },


  /* ── Investigations CRUD ───────────────────────────────── */

  fetchInvestigations: async () => {
    set({ isLoading: true, error: null });
    try {
      const data = await api.get('/investigations/');
      // data.investigations comes from backend, fallback to data directly if it is an array (e.g. from local test)
      const list = data && data.investigations ? data.investigations : (Array.isArray(data) ? data : []);
      set({ investigations: list, isLoading: false });
    } catch {
      // Fallback to mock data when backend is unavailable
      console.warn('Backend unavailable — using mock investigation data');
      set({ investigations: MOCK_INVESTIGATIONS, isLoading: false });
    }
  },

  createInvestigation: async (payload) => {
    set({ isLoading: true, error: null });
    try {
      const data = await api.post('/investigations/', payload);
      set((state) => ({
        investigations: [data, ...state.investigations],
        isLoading: false,
      }));
      return data;
    } catch {
      // Mock: create a fake investigation
      const mockInvestigation = {
        id: String(Date.now()),
        ...payload,
        status: 'active',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        node_count: 0,
        edge_count: 0,
      };
      set((state) => ({
        investigations: [mockInvestigation, ...state.investigations],
        isLoading: false,
      }));
      return mockInvestigation;
    }
  },

  deleteInvestigation: async (id) => {
    set({ error: null });
    try {
      await api.delete(`/investigations/${id}`);
    } catch {
      console.warn('Backend unavailable — deleting locally');
    }
    set((state) => ({
      investigations: state.investigations.filter((inv) => inv.id !== id),
    }));
  },

  fetchInvestigation: async (id) => {
    set({ isLoading: true, error: null, selectedNodeId: null });
    try {
      const data = await api.get(`/investigations/${id}`);
      set({ currentInvestigation: data, isLoading: false });
    } catch {
      // Fallback
      const mock = MOCK_INVESTIGATIONS.find((inv) => inv.id === id) || {
        id,
        name: `Investigation ${id}`,
        description: 'Mock investigation',
        status: 'active',
        target_type: 'person',
        target_value: 'John Doe',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        node_count: 0,
        edge_count: 0,
        tags: '',
      };
      set({ currentInvestigation: mock, isLoading: false });
    }
  },

  /* ── Graph Data ────────────────────────────────────────── */

  fetchGraphData: async (investigationId) => {
    set({ isLoading: true, error: null });
    try {
      const data = await api.get(`/investigations/${investigationId}/graph/`);
      set({ graphData: data, isLoading: false });
    } catch {
      console.warn('Backend unavailable — using mock graph data');
      set({ graphData: MOCK_GRAPH_DATA, isLoading: false });
    }
  },

  fetchAuditLogs: async (investigationId) => {
    try {
      const data = await api.get(`/investigations/${investigationId}/audit/`);
      // API returns list of AuditLogResponse
      set({ auditLogs: data || [] });
    } catch {
      console.warn('Backend unavailable — could not fetch audit logs');
      set({ auditLogs: [] });
    }
  },

  fetchActiveTasks: async (investigationId) => {
    try {
      const data = await api.get(`/investigations/${investigationId}/active-tasks`);
      set({ runningTools: Array.isArray(data) ? data : [] });
    } catch {
      console.warn('Backend unavailable - could not fetch active tasks');
    }
  },


  addNode: async (investigationId, nodeData) => {
    set({ error: null });
    try {
      const data = await api.post(`/investigations/${investigationId}/graph/nodes`, nodeData);
      set((state) => ({
        graphData: {
          ...state.graphData,
          nodes: [...state.graphData.nodes, data],
        },
      }));
      return data;
    } catch {
      // Mock: add locally
      const mockNode = {
        id: `n_${Date.now()}`,
        ...nodeData,
        x: 400 + Math.random() * 200 - 100,
        y: 300 + Math.random() * 200 - 100,
        confidence: 1.0,
        source_tool: 'manual',
      };
      set((state) => ({
        graphData: {
          ...state.graphData,
          nodes: [...state.graphData.nodes, mockNode],
        },
      }));
      return mockNode;
    }
  },

  updateNodePosition: (nodeId, x, y) => {
    set((state) => ({
      graphData: {
        ...state.graphData,
        nodes: state.graphData.nodes.map((node) =>
          node.id === nodeId ? { ...node, x, y } : node
        ),
      },
    }));
    // Fire and forget to backend
    const { currentInvestigation } = get();
    if (currentInvestigation) {
      api.put(`/investigations/${currentInvestigation.id}/graph/nodes/${nodeId}`, { x, y }).catch(() => {});
    }
  },

  batchUpdateNodePositions: (positions) => {
    // positions is an array of { id, x, y }
    set((state) => {
      const posMap = {};
      positions.forEach(p => { posMap[p.id] = p; });
      
      return {
        graphData: {
          ...state.graphData,
          nodes: state.graphData.nodes.map((node) => 
            posMap[node.id] ? { ...node, x: posMap[node.id].x, y: posMap[node.id].y } : node
          ),
        },
      };
    });

    const { currentInvestigation } = get();
    if (currentInvestigation && positions.length > 0) {
      api.put(`/investigations/${currentInvestigation.id}/graph/nodes/positions/batch`, {
        positions
      }).catch(err => console.error('Batch update failed:', err));
    }
  },

  addEdge: async (investigationId, edgeData) => {
    set({ error: null });
    try {
      const data = await api.post(`/investigations/${investigationId}/graph/edges`, edgeData);
      set((state) => ({
        graphData: {
          ...state.graphData,
          edges: [...state.graphData.edges, data],
        },
      }));
      return data;
    } catch {
      const mockEdge = {
        id: `e_${Date.now()}`,
        ...edgeData,
      };
      set((state) => ({
        graphData: {
          ...state.graphData,
          edges: [...state.graphData.edges, mockEdge],
        },
      }));
      return mockEdge;
    }
  },

  deleteNode: async (investigationId, nodeId, cascade = false) => {
    set({ error: null });
    try {
      await api.delete(`/investigations/${investigationId}/graph/nodes/${nodeId}${cascade ? '?cascade=true' : ''}`);
    } catch {
      console.warn('Backend unavailable — deleting node locally');
    }
    set((state) => ({
      graphData: {
        nodes: state.graphData.nodes.filter((n) => n.id !== nodeId),
        edges: state.graphData.edges.filter(
          (e) => e.source_node_id !== nodeId && e.target_node_id !== nodeId
        ),
      },
      selectedNodeId: state.selectedNodeId === nodeId ? null : state.selectedNodeId,
    }));
  },

  setSelectedNode: (nodeId) => set({ selectedNodeId: nodeId }),

  /* ── Live Updates (WebSockets) ─────────────────────────── */

  _onNodeAdded: (node) => {
    set((state) => {
      // Avoid duplicate rendering
      if (state.graphData.nodes.some((n) => n.id === node.id)) return {};
      return {
        graphData: {
          ...state.graphData,
          nodes: [...state.graphData.nodes, node],
        },
      };
    });
  },

  _onEdgeAdded: (edge) => {
    set((state) => {
      if (state.graphData.edges.some((e) => e.id === edge.id)) return {};
      return {
        graphData: {
          ...state.graphData,
          edges: [...state.graphData.edges, edge],
        },
      };
    });
  },

  _onNodeDeleted: (nodeId) => {
    set((state) => ({
      graphData: {
        nodes: state.graphData.nodes.filter((n) => n.id !== nodeId),
        edges: state.graphData.edges.filter(
          (e) => e.source_node_id !== nodeId && e.target_node_id !== nodeId
        ),
      },
      selectedNodeId: state.selectedNodeId === nodeId ? null : state.selectedNodeId,
    }));
  },

  _onEdgeDeleted: (edgeId) => {
    set((state) => ({
      graphData: {
        ...state.graphData,
        edges: state.graphData.edges.filter((e) => e.id !== edgeId),
      },
    }));
  },

  _onToolProgress: (data) => {
    set((state) => {
      // Find if we already have this tool running
      const toolIndex = state.runningTools.findIndex(t => t.tool === data.tool && t.target === data.target);
      const runningTools = [...state.runningTools];
      if (toolIndex >= 0) {
         runningTools[toolIndex] = { ...runningTools[toolIndex], latestMessage: data.message };
      } else {
         runningTools.push({ tool: data.tool, target: data.target, latestMessage: data.message });
      }
      return { runningTools };
    });
  },

  _onPlaybookProgress: (data) => {
    set({ playbookProgress: data });
    if (data.status === 'completed' || data.status === 'error') {
      // Keep the final state visible briefly, then clear it
      setTimeout(() => {
        set((state) => (state.playbookProgress === data ? { playbookProgress: null } : {}));
      }, 4000);
    }
  },

  /* ── OSINT Tool Execution ──────────────────────────────── */

  runTool: async (toolName, targetNodeId) => {
    const { currentInvestigation } = get();
    if (!currentInvestigation) return;

    set({ isLoading: true, error: null });
    try {
      await api.post(`/investigations/${currentInvestigation.id}/tools/run`, {
        tool_name: toolName,
        target_node_id: targetNodeId,
      });
      set({ isLoading: false });
    } catch (err) {
      const errMsg = err?.message || 'Failed to trigger tool execution';
      set({ error: errMsg, isLoading: false });
      throw err;
    }
  },
}));

export default useInvestigationStore;

