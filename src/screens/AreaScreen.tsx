import type { Props } from '../navigation';
import { useArea } from '../state/area';
import { AreaPicker } from '../ui/AreaPicker';
import { Page } from '../ui/kit';

export function AreaScreen({ navigation }: Props<'Area'>) {
  const { save } = useArea();
  return <Page><AreaPicker onPick={(area) => { save({ area }); navigation.goBack(); }} /></Page>;
}
