import { SafeAreaView } from 'react-native-safe-area-context'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useWorldColors, worldType } from './world-theme'
import { useReduceMotion } from '../platform/accessibility/use-reduced-motion'
import { useRef, useEffect, useState, type ReactNode } from 'react'
import {
  Platform,
  View,
  Text,
  StyleSheet,
  Pressable,
  Animated,
  Easing,
  Modal,
  useWindowDimensions
} from 'react-native'

export function SlidePage({ children }: { children: ReactNode }) {
  const reduceMotion = useReduceMotion()
  const { width } = useWindowDimensions()
  const [offset] = useState(() => new Animated.Value(reduceMotion ? 0 : width))
  useEffect(() => {
    const motion = Animated.timing(offset, {
      toValue: 0,
      easing: Easing.bezier(0.2, 0.8, 0.2, 1),
      duration: reduceMotion ? 0 : 200,
      useNativeDriver: true
    })
    motion.start()
    return () => motion.stop()
  }, [offset, reduceMotion])
  return (
    <Animated.View style={{ flex: 1, transform: [{ translateX: offset }] }}>
      {children}
    </Animated.View>
  )
}

export function WorldPanel({
  visible = true,
  onRequestClose,
  children
}: {
  visible?: boolean
  onRequestClose: () => void
  children: ReactNode
}) {
  if (!visible) {
    return null
  }
  return (
    <Modal transparent animationType="none" onRequestClose={onRequestClose}>
      <SlidePage>{children}</SlidePage>
    </Modal>
  )
}

type MenuEntry = { id: string; label: string; onPress: () => void; closeBeforePress?: boolean }
export function WorldMenu({
  visible,
  title,
  actions,
  onClose
}: {
  visible: boolean
  title?: string
  actions: MenuEntry[]
  onClose: () => void
}) {
  const colors = useWorldColors()
  const t = useMobileTranslation()
  const pending = useRef<(() => void) | undefined>(undefined)
  const finish = () => {
    const next = pending.current
    pending.current = undefined
    next?.()
  }
  return (
    <Modal
      visible={visible}
      onRequestClose={onClose}
      transparent
      animationType="none"
      onDismiss={finish}
    >
      <View style={{ flex: 1, backgroundColor: colors.scrim }}>
        {visible ? (
          <SlidePage>
            <SafeAreaView style={{ flex: 1 }} pointerEvents="box-none">
              <Pressable
                style={StyleSheet.absoluteFill}
                accessibilityRole="button"
                accessibilityLabel={t('common.close', 'Close')}
                onPress={onClose}
              />
              <View
                style={{
                  alignSelf: 'flex-end',
                  minWidth: 208,
                  maxWidth: '90%',
                  marginTop: 48,
                  marginRight: 12,
                  padding: 8,
                  backgroundColor: colors.bgBase,
                  borderRadius: 14
                }}
              >
                {title ? (
                  <Text
                    numberOfLines={1}
                    style={[worldType.caption, { padding: 12, color: colors.textMuted }]}
                  >
                    {title}
                  </Text>
                ) : null}
                {actions.map((item) => (
                  <Pressable
                    accessibilityRole="button"
                    key={item.id}
                    style={({ pressed }) => ({
                      padding: 12,
                      borderRadius: 8,
                      backgroundColor: pressed ? colors.bgRaised : 'transparent'
                    })}
                    onPress={() => {
                      onClose()
                      if (item.closeBeforePress && Platform.OS === 'ios') {
                        pending.current = item.onPress
                      } else {
                        item.onPress()
                      }
                    }}
                  >
                    <Text style={[worldType.body, { color: colors.textPrimary }]}>
                      {item.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </SafeAreaView>
          </SlidePage>
        ) : null}
      </View>
    </Modal>
  )
}
