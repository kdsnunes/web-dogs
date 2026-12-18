import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createShow,
  deletePlan,
  deleteShow,
  listShowPlans,
  listShows,
  updateShow,
  upsertPlan,
  type ShowFormValues,
} from './api';
import {
  deleteDogTitle,
  listDogTitles,
  upsertDogTitle,
  type DogTitleFormValues,
} from './titlesApi';
import { listCircularOverview, reviewOffering } from './circularsApi';
import { listBreedProfiles, listBreedResults, listBreedYears, listPistaEvents, listPistaResults } from './pistaApi';
import type { DogIdentity } from './pista';
import type { ShowPlanStatus } from './types';

/** Calendário coletado das fontes (DogShow etc.) em um ano. */
export function usePistaEvents(year: number) {
  return useQuery({ queryKey: ['pista-events', year], queryFn: () => listPistaEvents(year) });
}

/** Circulares, documentos e ofertas de título de um ano. */
export function useCircularOverview(year: number) {
  return useQuery({ queryKey: ['circulars', year], queryFn: () => listCircularOverview(year) });
}

export function useReviewOffering() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { offeringId: string; action: 'approved' | 'rejected'; note: string }) =>
      reviewOffering(input.offeringId, input.action, input.note),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['circulars'] }),
  });
}

/** Resultados de pista coletados para os cães informados (todos os anos coletados). */
export function usePistaResults(dogs: DogIdentity[] | undefined) {
  const identities = (dogs ?? []).map((d) => ({
    id: d.id,
    registration_number: d.registration_number,
    registered_name: d.registered_name,
  }));
  const key = identities
    .map((d) => `${d.registration_number ?? ''}|${d.registered_name ?? ''}`)
    .sort()
    .join(';');
  return useQuery({
    queryKey: ['pista-results', key],
    queryFn: () => listPistaResults(identities),
    enabled: dogs !== undefined,
  });
}

/** Anos com resultado já gravado, do mais recente ao mais antigo. */
export function useBreedYears() {
  return useQuery({ queryKey: ['breed-years'], queryFn: () => listBreedYears() });
}

/** Todos os Shibas de um ano, para o monitor da raça. */
export function useBreedResults(year: number | 'all') {
  return useQuery({
    queryKey: ['breed-results', year],
    queryFn: () => listBreedResults(year === 'all' ? null : year),
  });
}

/** Proprietário e criador dos cães vistos em pista. */
export function useBreedProfiles() {
  return useQuery({ queryKey: ['breed-profiles'], queryFn: () => listBreedProfiles() });
}

export function useShows(year: number) {
  return useQuery({ queryKey: ['shows', year], queryFn: () => listShows(year) });
}

export function useShowPlans() {
  return useQuery({ queryKey: ['show-plans'], queryFn: listShowPlans });
}

export function useCreateShow(organizationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values: ShowFormValues) => createShow(organizationId, values),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['shows'] }),
  });
}

export function useUpdateShow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, values }: { id: string; values: ShowFormValues }) => updateShow(id, values),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['shows'] }),
  });
}

export function useDeleteShow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteShow(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shows'] });
      qc.invalidateQueries({ queryKey: ['show-plans'] });
    },
  });
}

export function useUpsertPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: {
      organizationId: string;
      showId: string;
      dogId: string;
      status: ShowPlanStatus;
    }) => upsertPlan(p),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['show-plans'] }),
  });
}

export function useDeletePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ showId, dogId }: { showId: string; dogId: string }) => deletePlan(showId, dogId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['show-plans'] }),
  });
}

export function useDogTitles() {
  return useQuery({ queryKey: ['dog-titles'], queryFn: listDogTitles });
}

export function useUpsertDogTitle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: { organizationId: string; dogId: string; values: DogTitleFormValues }) =>
      upsertDogTitle(p),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dog-titles'] }),
  });
}

export function useDeleteDogTitle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteDogTitle(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dog-titles'] }),
  });
}
