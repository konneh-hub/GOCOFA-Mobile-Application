import { useLocalSearchParams } from 'expo-router';

import { AdminScreen } from '@/components/admin/admin-screen';
import { getAdminModule } from '@/lib/admin-modules';

export default function AdminModuleRoute() {
  const { module } = useLocalSearchParams<{ module?: string }>();
  const selectedModule = getAdminModule(module);

  return <AdminScreen moduleId={selectedModule?.id} view="module" />;
}
