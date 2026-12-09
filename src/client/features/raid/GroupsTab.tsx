// Groupes tab: officers build the groups of 5, everyone else sees them.

import { useEffect } from 'react'
import type { RaidDetail } from '../../../shared/types.ts'
import { useIsOfficer } from '../../api.ts'
import { setGroupDraft } from '../compo/draftStore.ts'
import { GroupEditor } from '../compo/GroupEditor.tsx'
import { GroupsView } from '../compo/GroupsView.tsx'

export function GroupsTab({ raid }: { raid: RaidDetail }) {
  const officer = useIsOfficer()
  // A draft left by an officer session that ended has nothing to do here any more.
  useEffect(() => {
    if (!officer) setGroupDraft(raid.id, null)
  }, [officer, raid.id])
  return officer ? <GroupEditor raid={raid} /> : <GroupsView raid={raid} />
}
