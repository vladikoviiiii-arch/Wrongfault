!include nsDialogs.nsh
!include LogicLib.nsh

!macro customHeader
  Var /GLOBAL WfDeskCheck
  Var /GLOBAL WfDeskState
!macroend

!macro customPageAfterChangeDir
  Function WfDeskPage
    nsDialogs::Create 1018
    Pop $0
    ${NSD_CreateLabel} 0 0 100% 24u "Choose additional options for Wrongfault."
    Pop $0
    ${NSD_CreateCheckbox} 0 32u 100% 12u "Add Wrongfault to the desktop"
    Pop $WfDeskCheck
    ${NSD_Check} $WfDeskCheck
    nsDialogs::Show
  FunctionEnd
  Function WfDeskLeave
    ${NSD_GetState} $WfDeskCheck $WfDeskState
  FunctionEnd
  Page custom WfDeskPage WfDeskLeave
!macroend

!macro customInstall
  ${If} $WfDeskState == ${BST_CHECKED}
    CreateShortCut "$DESKTOP\Wrongfault.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${EndIf}
!macroend

!macro customUnInstall
  Delete "$DESKTOP\Wrongfault.lnk"
!macroend
