// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { useAppStore } from '@/store/index'
import {
  APP_RAIL_DESTINATION_IDS,
  selectRailPageHidesWorkspaceList
} from '@/components/app-rail/app-rail-layout'
import {
  activateRailDestination,
  isRailDestinationShown
} from '@/components/app-rail/app-rail-destinations'
import { canShowRightSidebarForView } from '@/components/right-sidebar/visibility/right-sidebar-visibility'
import { isTopLevelView } from '../../../../shared/ui-chrome/top-level-view'

const initialState = useAppStore.getState()

describe('workbench left-rail entry', () => {
  afterEach(() => {
    useAppStore.setState(initialState, true)
  })

  it('registers workbench as the first rail destination and valid top-level view', () => {
    expect(APP_RAIL_DESTINATION_IDS[0]).toBe('workbench')
    expect(isTopLevelView('workbench')).toBe(true)
    expect(canShowRightSidebarForView('workbench')).toBe(false)
  })

  it('shows workbench by default and allows hiding via showWorkbenchButton', () => {
    expect(isRailDestinationShown({ settings: null }, 'workbench')).toBe(true)
    expect(
      isRailDestinationShown(
        { settings: { ...initialState.settings!, showWorkbenchButton: false } },
        'workbench'
      )
    ).toBe(false)
  })

  it('opens and closes workbench view while hiding workspace list in rail mode', () => {
    useAppStore.setState({
      activeView: 'terminal',
      settings: { ...initialState.settings!, experimentalAppRail: true }
    })

    activateRailDestination('workbench')
    const opened = useAppStore.getState()
    expect(opened.activeView).toBe('workbench')
    expect(opened.previousViewBeforeWorkbench).toBe('terminal')
    expect(selectRailPageHidesWorkspaceList(opened)).toBe(true)

    opened.closeWorkbenchPage()
    expect(useAppStore.getState().activeView).toBe('terminal')
  })
})
