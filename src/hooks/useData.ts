// Data hooks shared by the pages. Each one wraps a call from src/services/api.ts.

import { useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/services/api";

export const useTickets = () => useQuery({ queryKey: ["tickets"], queryFn: api.getTickets });
export const useTicket = (id: string) =>
  useQuery({ queryKey: ["tickets", id], queryFn: () => api.getTicket(id) });
export const useUsers = () => useQuery({ queryKey: ["users"], queryFn: api.getUsers });
export const useCustomers = () => useQuery({ queryKey: ["customers"], queryFn: api.getCustomers });
export const useTemplates = () => useQuery({ queryKey: ["templates"], queryFn: api.getTemplates });
export const useDashboardStats = () =>
  useQuery({ queryKey: ["dashboard"], queryFn: api.getDashboardStats });
export const useReports = () => useQuery({ queryKey: ["reports"], queryFn: api.getReports });

/** Call after any change so every list, chart and counter reloads. */
export function useRefreshData() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries();
}
