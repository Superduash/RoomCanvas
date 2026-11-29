import { useConfig } from '../api/queries';

export function useFeature(name: string): boolean {
  const { data } = useConfig();
  return data?.features?.[name] ?? false;
}
